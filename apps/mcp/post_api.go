package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"pkg/prometheusutil"
	"strings"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

const mcpPostHandlerName = "POST /mcp"

func (s *mcpService) post(w http.ResponseWriter, r *http.Request) {
	var err error

	ctx := r.Context()
	startTime := time.Now()

	prometheusutil.IncrementProcessed(mcpPostHandlerName, "call")

	defer func() {
		p := recover()
		if p != nil {
			w.WriteHeader(http.StatusInternalServerError)

			err = fmt.Errorf("panic: %v", p)
		}

		if err != nil {
			slog.ErrorContext(ctx, err.Error())
			prometheusutil.IncrementProcessed(mcpPostHandlerName, "error")
		}

		prometheusutil.OpDuration(mcpPostHandlerName, time.Since(startTime))
	}()

	slog.DebugContext(ctx, fmt.Sprintf("%v called", mcpPostHandlerName))

	if status, response := prepareOriginResponse(w, r, []string{http.MethodPost, http.MethodGet, http.MethodDelete, http.MethodOptions}); response != nil {
		writeJSONRPC(w, status, response)
		return
	}

	// Modern clients can start with any method, without an initialize handshake.
	if statelessVersion(protocolVersionFromHeader(r)) {
		s.handler.ServeHTTP(w, r)
		return
	}

	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxMCPBodyBytes))
	if err != nil {
		if _, tooLarge := err.(*http.MaxBytesError); tooLarge {
			http.Error(w, "Request too large", http.StatusRequestEntityTooLarge)
			return
		}
		err = fmt.Errorf("body unreadable: %w", err)

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)

		_ = json.NewEncoder(w).Encode(jsonRPCResponse{
			JSONRPC: "2.0",
			Error: &jsonRPCError{
				Code:    -32700,
				Message: "Failed to read request body",
			},
		})

		return
	}

	if len(bytes.TrimSpace(body)) == 0 {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)

		_ = json.NewEncoder(w).Encode(jsonRPCResponse{
			JSONRPC: "2.0",
			Error: &jsonRPCError{
				Code:    -32700,
				Message: "Request body must not be empty",
			},
		})

		return
	}

	trimmedBody := bytes.TrimSpace(body)
	if len(trimmedBody) > 0 && trimmedBody[0] == '[' {
		accepted, status, response := validateOneWayBatchRequest(r, trimmedBody)
		if response != nil {
			writeJSONRPC(w, status, response)
			return
		}
		if accepted {
			w.WriteHeader(http.StatusAccepted)
			return
		}

		writeJSONRPC(w, http.StatusBadRequest, &jsonRPCResponse{
			JSONRPC: "2.0",
			ID:      nil,
			Error: &jsonRPCError{
				Code:    -32600,
				Message: "JSON-RPC batch requests with callable methods are not supported",
			},
		})

		return
	}

	var req jsonRPCRequest

	err = json.Unmarshal(body, &req)
	if err != nil {
		err = fmt.Errorf("failed to unmarshal request: %w", err)

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)

		_ = json.NewEncoder(w).Encode(jsonRPCResponse{
			JSONRPC: "2.0",
			Error: &jsonRPCError{
				Code:    -32700,
				Message: "Invalid JSON-RPC payload",
			},
		})

		return
	}

	// A missing or downgraded HTTP header must not turn a modern call
	// into an unchecked legacy operation.
	if requiresStatelessProtocol(req) {
		writeJSONRPC(w, http.StatusBadRequest, &jsonRPCResponse{
			JSONRPC: "2.0", ID: req.ID,
			Error: &jsonRPCError{Code: mcp.CodeHeaderMismatch, Message: "Expected a matching MCP-Protocol-Version header for a stateless request"},
		})
		return
	}

	hasID := jsonRPCMessageHasID(body)
	if req.Method == "" {
		status, response := validateOptionalSessionRequest(r)
		if response != nil {
			writeJSONRPC(w, status, response)
			return
		}

		w.WriteHeader(http.StatusAccepted)
		return
	}

	if !hasID || isJSONRPCNotificationMethod(req.Method) {
		if req.Method != "initialize" {
			status, response := validateOptionalSessionRequest(r)
			if response != nil {
				writeJSONRPC(w, status, response)
				return
			}
		}

		w.WriteHeader(http.StatusAccepted)
		return
	}

	if req.Method != "initialize" {
		status, response := validateSessionForMethod(r, req.Method)
		if response != nil {
			writeJSONRPC(w, status, response)
			return
		}
	}

	responseStatus, responseBody := handleMCPRequest(ctx, r, req)
	if responseBody == nil {
		w.WriteHeader(responseStatus)
		return
	}

	if req.Method == "initialize" && responseBody.Error == nil {
		var params initializeParams
		if err := json.Unmarshal(req.Params, &params); err == nil {
			protocolVersion := negotiateProtocolVersion(params.ProtocolVersion)
			session := sessionRegistry.create(protocolVersion)
			w.Header().Set("MCP-Session-Id", session.ID)
		}
	}

	if err = writeJSONRPCEvent(w, responseStatus, responseBody); err != nil {
		err = fmt.Errorf("failed to write response event: %w", err)
		return
	}

	slog.DebugContext(ctx, fmt.Sprintf("%v complete", mcpPostHandlerName))
}

func writeJSONRPCEvent(w http.ResponseWriter, status int, response *jsonRPCResponse) error {
	responseBytes, err := json.Marshal(response)
	if err != nil {
		return err
	}

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(status)

	if _, err := fmt.Fprintf(w, "event: message\ndata: %s\n\n", responseBytes); err != nil {
		return err
	}

	if flusher, ok := w.(http.Flusher); ok {
		flusher.Flush()
	}

	return nil
}

func validateSessionForMethod(r *http.Request, method string) (int, *jsonRPCResponse) {
	if methodRequiresSession(method) || sessionIDFromRequest(r) != "" {
		_, _, status, response := validateSessionRequest(r)
		return status, response
	}

	return validateProtocolHeader(r)
}

func validateOptionalSessionRequest(r *http.Request) (int, *jsonRPCResponse) {
	if sessionIDFromRequest(r) != "" {
		_, _, status, response := validateSessionRequest(r)
		return status, response
	}

	return validateProtocolHeader(r)
}

func validateProtocolHeader(r *http.Request) (int, *jsonRPCResponse) {
	protocolVersion := protocolVersionFromHeader(r)
	if protocolVersion != "" && negotiateProtocolVersion(protocolVersion) != protocolVersion {
		return http.StatusBadRequest, &jsonRPCResponse{
			JSONRPC: "2.0",
			ID:      nil,
			Error: &jsonRPCError{
				Code:    -32600,
				Message: "Unsupported MCP protocol version",
			},
		}
	}

	return 0, nil
}

func methodRequiresSession(method string) bool {
	return method == "resources/subscribe" || method == "resources/unsubscribe"
}

type jsonRPCMessageShape struct {
	ID     json.RawMessage `json:"id"`
	Method string          `json:"method"`
}

func validateOneWayBatchRequest(r *http.Request, body []byte) (bool, int, *jsonRPCResponse) {
	var messages []json.RawMessage
	if err := json.Unmarshal(body, &messages); err != nil || len(messages) == 0 {
		return false, http.StatusBadRequest, &jsonRPCResponse{
			JSONRPC: "2.0",
			ID:      nil,
			Error: &jsonRPCError{
				Code:    -32600,
				Message: "Invalid JSON-RPC batch payload",
			},
		}
	}

	for _, message := range messages {
		oneWay, err := isOneWayJSONRPCMessage(message)
		if err != nil {
			return false, http.StatusBadRequest, &jsonRPCResponse{
				JSONRPC: "2.0",
				ID:      nil,
				Error: &jsonRPCError{
					Code:    -32600,
					Message: "Invalid JSON-RPC batch item",
				},
			}
		}
		if !oneWay {
			return false, 0, nil
		}
	}

	status, response := validateOptionalSessionRequest(r)
	if response != nil {
		return false, status, response
	}

	return true, 0, nil
}

func isOneWayJSONRPCMessage(message []byte) (bool, error) {
	trimmed := bytes.TrimSpace(message)
	if len(trimmed) == 0 || trimmed[0] != '{' {
		return false, fmt.Errorf("json-rpc batch item must be an object")
	}

	var shape jsonRPCMessageShape
	if err := json.Unmarshal(message, &shape); err != nil {
		return false, err
	}

	if shape.Method == "" {
		return true, nil
	}

	if isJSONRPCNotificationMethod(shape.Method) {
		return true, nil
	}

	return shape.ID == nil, nil
}

func jsonRPCMessageHasID(body []byte) bool {
	var shape jsonRPCMessageShape
	if err := json.Unmarshal(body, &shape); err != nil {
		return false
	}
	return shape.ID != nil
}

func isJSONRPCNotificationMethod(method string) bool {
	return strings.HasPrefix(method, "notifications/")
}
