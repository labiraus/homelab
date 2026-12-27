package main

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"pkg/base"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/jsonrpc"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// This is the protocol boundary between initialize sessions and per-request
// metadata. The SDK negotiates specific supported revisions on the latter.
const firstStatelessVersion = "2026-07-28"

// Leave room for a 32 MiB document after base64 encoding and JSON framing.
const maxMCPBodyBytes = 48 << 20

type mcpService struct {
	server  *mcp.Server
	handler http.Handler
}

func statelessVersion(version string) bool {
	return version >= firstStatelessVersion
}

func requiresStatelessProtocol(req jsonRPCRequest) bool {
	if req.Method == "server/discover" || req.Method == "subscriptions/listen" {
		return true
	}
	var params struct {
		Meta map[string]json.RawMessage `json:"_meta"`
	}
	return json.Unmarshal(req.Params, &params) == nil && params.Meta[mcp.MetaKeyProtocolVersion] != nil
}

func newMCPService() *mcpService {
	server := mcp.NewServer(&mcp.Implementation{Name: "labiraus", Version: base.BuildVersion}, &mcp.ServerOptions{
		Instructions: serverInstructions,
		Capabilities: &mcp.ServerCapabilities{
			Tools:     &mcp.ToolCapabilities{},
			Prompts:   &mcp.PromptCapabilities{},
			Resources: &mcp.ResourceCapabilities{Subscribe: true},
		},
		SetCacheable: func(_ context.Context, _ mcp.Request, c *mcp.Cacheable) {
			// Results depend on authenticated identity and current membership.
			*c = mcp.Cacheable{CacheScope: "private", TTLMs: 0}
		},
		SubscribeHandler: func(_ context.Context, req *mcp.SubscribeRequest) error {
			if !subscribable(req.Params.URI) {
				return &jsonrpc.Error{Code: jsonrpc.CodeInvalidParams, Message: "Unknown subscribable resource URI"}
			}
			return nil
		},
		// The SDK owns the subscription lifetime, including disconnect cleanup.
		UnsubscribeHandler: func(context.Context, *mcp.UnsubscribeRequest) error { return nil },
	})

	var catalog manifestDocument
	addCatalog(&catalog)
	for _, tool := range catalog.Tools {
		server.AddTool(sdkDescriptor[mcp.Tool](tool), sdkCallTool)
	}
	for _, prompt := range catalog.Prompts {
		server.AddPrompt(sdkDescriptor[mcp.Prompt](prompt), sdkGetPrompt)
	}
	for _, resource := range catalog.Resources {
		server.AddResource(sdkDescriptor[mcp.Resource](resource), sdkReadResource)
	}
	for _, template := range catalog.ResourceTemplates {
		t := sdkDescriptor[mcp.ResourceTemplate](template)
		// Keep reserved characters such as slashes in object keys and @ in email addresses.
		t.URITemplate = strings.NewReplacer(
			"{objectKey}", "{+objectKey}", "{documentId}", "{+documentId}", "{email}", "{+email}",
		).Replace(t.URITemplate)
		server.AddResourceTemplate(t, sdkReadResource)
	}
	handler := mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return server }, &mcp.StreamableHTTPOptions{
		Stateless:                    true,
		PropagateRequestCancellation: true,
		MaxRequestBodyBytes:          maxMCPBodyBytes,
		StreamKeepAlive:              mcpKeepaliveInterval,
	})
	return &mcpService{server: server, handler: handler}
}

// Only static catalogue descriptors pass through this conversion at startup.
// Retain the same annotations, input schemas and Labiraus metadata on both
// protocols. Fail startup if a descriptor cannot be registered.
func sdkDescriptor[T any](src any) *T {
	b, err := json.Marshal(src)
	if err != nil {
		panic(err)
	}
	var dst T
	if err := json.Unmarshal(b, &dst); err != nil {
		panic(err)
	}
	return &dst
}

func sdkError(e *jsonRPCError) error {
	return &jsonrpc.Error{Code: int64(e.Code), Message: e.Message}
}

func sdkCallTool(ctx context.Context, req *mcp.CallToolRequest) (*mcp.CallToolResult, error) {
	out, problem := callTool(ctx, &http.Request{Header: req.Extra.Header}, req.Params.Name, req.Params.Arguments)
	if problem != nil {
		return nil, sdkError(problem)
	}
	return &mcp.CallToolResult{
		Content:           []mcp.Content{&mcp.TextContent{Text: out.text}},
		StructuredContent: out.structured,
		IsError:           out.failed,
	}, nil
}

func sdkGetPrompt(_ context.Context, req *mcp.GetPromptRequest) (*mcp.GetPromptResult, error) {
	args := make(map[string]any, len(req.Params.Arguments))
	for k, v := range req.Params.Arguments {
		args[k] = v
	}
	description, messages, problem := renderPrompt(req.Params.Name, args)
	if problem != nil {
		return nil, sdkError(problem)
	}
	result := &mcp.GetPromptResult{Description: description}
	for _, msg := range messages {
		result.Messages = append(result.Messages, &mcp.PromptMessage{
			Role:    mcp.Role(msg.Role),
			Content: &mcp.TextContent{Text: msg.Content.Text},
		})
	}
	return result, nil
}

func sdkReadResource(ctx context.Context, req *mcp.ReadResourceRequest) (*mcp.ReadResourceResult, error) {
	response, problem := readResource(ctx, &http.Request{Header: req.Extra.Header}, req.Params.URI)
	if problem != nil {
		return nil, sdkError(problem)
	}
	item := &mcp.ResourceContents{URI: req.Params.URI, MIMEType: response.ContentType}
	if isTextContentType(response.ContentType) {
		item.Text = response.Body
	} else {
		item.Blob = []byte(response.Body)
	}
	return &mcp.ReadResourceResult{Contents: []*mcp.ResourceContents{item}}, nil
}

func (s *mcpService) notifyDocument(ctx context.Context, id string) {
	sessionRegistry.notifyResourceUpdated(id)
	if err := s.server.ResourceUpdated(ctx, &mcp.ResourceUpdatedNotificationParams{URI: documentNotificationResourceURI(id)}); err != nil {
		slog.WarnContext(ctx, "MCP resource update failed", "error", err)
	}
}
