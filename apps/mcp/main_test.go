package main

import (
	"net/http"
	"os"
	"testing"

	"pkg/base"
	"pkg/prometheusutil"
)

// Exercise the same POST handler as the service for compatibility tests.
var mcpPostAPI = newMCPService().post

func TestMain(m *testing.M) {
	// The transport handlers record metrics even when called in isolation.
	base.ServiceName = "mcp_test"
	prometheusutil.Start(http.NewServeMux())
	os.Exit(m.Run())
}

func TestMCPHandler(t *testing.T) {
	request, recorder := httptestJSONRequest(t, http.MethodGet, "/mcp", "")
	mcpHandler(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d", http.StatusOK, recorder.Code)
	}
}
