package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"pkg/api"
	"pkg/base"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func TestSDKClient(t *testing.T) {
	t.Setenv("WORLDBUILDER_MCP_ENABLED", "true")
	s := newMCPService()
	endpoint := httptest.NewServer(http.HandlerFunc(s.post))
	defer endpoint.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	client := mcp.NewClient(&mcp.Implementation{Name: "fixture", Version: "1"}, nil)
	session, err := client.Connect(ctx, &mcp.StreamableClientTransport{Endpoint: endpoint.URL + "/mcp"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer session.Close()
	info := session.InitializeResult()
	if info.ProtocolVersion != "2026-07-28" || info.ServerInfo.Version != base.BuildVersion || session.ID() != "" {
		t.Fatalf("unexpected negotiation: %+v, session %q", info, session.ID())
	}
	catalog := buildManifest(httptest.NewRequest("GET", "/.well-known/mcp.json", nil))
	if !slices.Equal(catalog.SupportedVersions, append([]string{info.ProtocolVersion}, supportedProtocolVersions...)) {
		t.Fatalf("discovery differs from available transports: %v", catalog.SupportedVersions)
	}
	tools, err := session.ListTools(ctx, nil)
	if err != nil || len(tools.Tools) != len(catalog.Tools) {
		t.Fatalf("tools: %v %v", tools, err)
	}
	prompts, err := session.ListPrompts(ctx, nil)
	if err != nil || len(prompts.Prompts) != len(catalog.Prompts) {
		t.Fatalf("prompts: %v %v", prompts, err)
	}
	resources, err := session.ListResources(ctx, nil)
	if err != nil || len(resources.Resources) != len(catalog.Resources) {
		t.Fatalf("resources: %v %v", resources, err)
	}
	templates, err := session.ListResourceTemplates(ctx, nil)
	if err != nil || len(templates.ResourceTemplates) != len(catalog.ResourceTemplates) {
		t.Fatalf("templates: %v %v", templates, err)
	}
	p := &mcp.GetPromptParams{Name: "documents.history.prompt", Arguments: map[string]string{"documentId": "example-id"}}
	rendered, err := session.GetPrompt(ctx, p)
	if err != nil || len(rendered.Messages) == 0 || !strings.Contains(rendered.Messages[0].Content.(*mcp.TextContent).Text, "example-id") {
		t.Fatalf("prompt: %v %v", rendered, err)
	}
	p.Arguments["unexpected"] = "bad"
	if _, err := session.GetPrompt(ctx, p); err == nil {
		t.Fatal("accepted unknown prompt argument")
	}

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/api/auth/users/reader@example.invalid":
			io.WriteString(w, `{"active":true}`)
		case "/api/documents/inventory":
			io.WriteString(w, `{"count":1}`)
		default:
			t.Errorf("unexpected upstream path %s", r.URL.Path)
			w.WriteHeader(404)
		}
	}))
	defer upstream.Close()
	t.Setenv("API_BASE_URL", upstream.URL)
	resource, err := session.ReadResource(ctx, &mcp.ReadResourceParams{URI: "homelab://mcp/postgres/auth/users/reader@example.invalid"})
	if err != nil || len(resource.Contents) != 1 || resource.Contents[0].Text != `{"active":true}` {
		t.Fatalf("read: %v %v", resource, err)
	}
	result, err := session.CallTool(ctx, &mcp.CallToolParams{Name: "documents.inventory.list"})
	if err != nil || result.IsError || len(result.Content) != 1 || result.Content[0].(*mcp.TextContent).Text != `{"count":1}` {
		t.Fatalf("tool: %v %v", result, err)
	}
}

func statelessRequest(t *testing.T, method string, params map[string]any) *http.Request {
	t.Helper()
	params["_meta"] = map[string]any{
		mcp.MetaKeyProtocolVersion:    "2026-07-28",
		mcp.MetaKeyClientCapabilities: map[string]any{},
		mcp.MetaKeyClientInfo:         map[string]string{"name": "fixture", "version": "1"},
	}
	body, err := json.Marshal(jsonRPCRequest{JSONRPC: "2.0", ID: 1, Method: method, Params: mustMarshalParams(t, params)})
	if err != nil {
		t.Fatal(err)
	}
	req, err := http.NewRequestWithContext(t.Context(), http.MethodPost, "/mcp", bytes.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Accept", "application/json, text/event-stream")
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("MCP-Protocol-Version", "2026-07-28")
	req.Header.Set("Mcp-Method", method)
	for _, field := range []string{"name", "uri"} {
		if name, ok := params[field].(string); ok {
			req.Header.Set("Mcp-Name", name)
		}
	}
	return req
}

func TestSDKHeaderValidation(t *testing.T) {
	s := newMCPService()
	for _, tc := range []struct {
		header, value string
		status        int
	}{
		{"MCP-Protocol-Version", "", 400},
		{"MCP-Protocol-Version", "2025-11-25", 400},
		{"Mcp-Method", "tools/list", 400},
		{"Mcp-Method", "", 400},
		{"Mcp-Name", "wrong", 400},
		{"Mcp-Name", "", 400},
		{"Origin", "https://untrusted.invalid", 403},
	} {
		req := statelessRequest(t, "prompts/get", map[string]any{"name": "postgres.auth.userCount.prompt"})
		if tc.value == "" {
			req.Header.Del(tc.header)
		} else {
			req.Header.Set(tc.header, tc.value)
		}
		w := httptest.NewRecorder()
		s.post(w, req)
		var response jsonRPCResponse
		if w.Code != tc.status || (tc.status == 400 && (json.Unmarshal(w.Body.Bytes(), &response) != nil || response.Error == nil || response.Error.Code != mcp.CodeHeaderMismatch)) {
			t.Errorf("%s=%q: got %d %s", tc.header, tc.value, w.Code, w.Body)
		}
	}
	for method, handler := range map[string]http.HandlerFunc{"GET": mcpGetAPI, "DELETE": mcpDeleteAPI} {
		req := httptest.NewRequest(method, "/mcp", nil)
		req.Header.Set("Accept", "text/event-stream")
		req.Header.Set("MCP-Protocol-Version", "2026-07-28")
		w := httptest.NewRecorder()
		handler(w, req)
		if w.Code != 405 || w.Header().Get("Allow") != "POST" {
			t.Errorf("%s: %d %s", method, w.Code, w.Body)
		}
	}
}

func TestSDKStatelessToolDelegation(t *testing.T) {
	t.Setenv("WORLDBUILDER_MCP_ENABLED", "true")
	key := strings.Repeat("k", 32)
	t.Setenv("WORLDBUILDER_MCP_KEY", key)
	t.Setenv("MCP_OAUTH_ISSUER_URL", "https://fixture.invalid")
	const tick = "9223372036854775807"
	authority := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/mcp-oauth/check" {
			if r.Header.Get("Authorization") != "Bearer fixture" {
				w.WriteHeader(401)
				return
			}
			w.Header().Set("X-Auth-Request-Email", "reader@example.invalid")
			return
		}
		raw, _ := io.ReadAll(r.Body)
		actor, err := api.VerifyDelegation([]byte(key), r.Header.Get("X-Worldbuilder-Delegation"), "worldbuilder-mcp-v1", r.Method, r.URL.RequestURI(), raw, time.Now())
		if err != nil || actor != "reader@example.invalid" || r.Header.Get("Authorization") != "" || !bytes.Contains(raw, []byte(tick)) {
			t.Errorf("invalid delegated request: %s %s %v", actor, raw, err)
		}
		w.Write([]byte(`{"until":` + tick + "}"))
	}))
	defer authority.Close()
	t.Setenv("API_BASE_URL", authority.URL)
	handler := requireTransportIdentity(http.HandlerFunc(newMCPService().post))
	for _, authorized := range []bool{false, true} {
		req := statelessRequest(t, "tools/call", map[string]any{"name": "worldbuilder.canon", "arguments": map[string]any{"worldId": "world", "timeline": "main", "at": json.Number(tick)}})
		req.Header.Set("X-Forwarded-Email", "forged@example.invalid")
		if authorized {
			req.Header.Set("Authorization", "Bearer fixture")
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		if !authorized {
			if w.Code != 401 {
				t.Fatalf("forged caller status: %d", w.Code)
			}
			continue
		}
		if w.Code != 200 || w.Header().Get("MCP-Session-Id") != "" || !strings.Contains(w.Body.String(), `"structuredContent":{"until":`+tick+"}") {
			t.Fatalf("tool call: %d %s", w.Code, w.Body)
		}
	}
}

func TestSDKDocumentSubscription(t *testing.T) {
	s := newMCPService()
	endpoint := httptest.NewServer(http.HandlerFunc(s.post))
	defer endpoint.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	uri := documentNotificationResourceURI("example")
	req := statelessRequest(t, "subscriptions/listen", map[string]any{"notifications": map[string]any{"resourceSubscriptions": []string{uri}}})
	req.URL.Scheme = "http"
	req.URL.Host = endpoint.Listener.Addr().String()
	response, err := endpoint.Client().Do(req.WithContext(ctx))
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	scanner := bufio.NewScanner(response.Body)
	expect := func(method string) {
		t.Helper()
		for scanner.Scan() {
			if data, ok := strings.CutPrefix(scanner.Text(), "data:"); ok {
				var msg jsonRPCRequest
				if json.Unmarshal([]byte(data), &msg) != nil || msg.Method != method || !bytes.Contains(msg.Params, []byte(uri)) {
					t.Fatalf("expected %s for %s, got %s", method, uri, data)
				}
				return
			}
		}
		t.Fatalf("missing %s, status %d: %v", method, response.StatusCode, scanner.Err())
	}
	expect("notifications/subscriptions/acknowledged")
	s.notifyDocument(ctx, "other")
	s.notifyDocument(ctx, "example")
	expect("notifications/resources/updated")
}
