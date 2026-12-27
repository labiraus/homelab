package main

import (
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"net/http/httputil"
	"net/url"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"

	"external/mcpauth"
	"pkg/api"
	"pkg/postgresutil"
)

func fixtureOIDC(t *testing.T) {
	type obj = map[string]any
	const fixtureIssuer = "http://127.0.0.1:9080"
	const email = "reader@example.invalid"
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	enc := base64.RawURLEncoding.EncodeToString
	encode := func(v any) string { b, _ := json.Marshal(v); return enc(b) }
	serveFixture(t, "127.0.0.1:9080", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		reply := func(o obj) { _ = json.NewEncoder(w).Encode(o) }
		switch r.URL.Path {
		case "/.well-known/openid-configuration":
			reply(obj{"issuer": fixtureIssuer, "authorization_endpoint": fixtureIssuer + "/authorize", "token_endpoint": fixtureIssuer + "/token", "jwks_uri": fixtureIssuer + "/keys", "userinfo_endpoint": fixtureIssuer + "/userinfo", "id_token_signing_alg_values_supported": []string{"RS256"}, "response_types_supported": []string{"code"}, "subject_types_supported": []string{"public"}})
		case "/keys":
			reply(obj{"keys": []obj{{"kty": "RSA", "use": "sig", "kid": "fixture", "alg": "RS256", "n": enc(key.N.Bytes()), "e": "AQAB"}}})
		case "/authorize":
			q := r.URL.Query()
			if q.Get("redirect_uri") != "https://mcp.fixture.invalid/oauth2/callback" {
				w.WriteHeader(400)
				return
			}
			http.Redirect(w, r, q.Get("redirect_uri")+"?"+url.Values{"state": {q.Get("state")}, "code": {"mock" + q.Get("nonce")}}.Encode(), 302)
		case "/token":
			now := time.Now().Unix()
			msg := encode(obj{"alg": "RS256", "kid": "fixture"}) + "." + encode(obj{"sub": "test-user", "email": email, "email_verified": true, "iss": fixtureIssuer, "aud": "fixture", "iat": now, "exp": now + 3600, "nonce": strings.TrimPrefix(r.FormValue("code"), "mock")})
			hash := sha256.Sum256([]byte(msg))
			signature, err := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, hash[:])
			if err != nil {
				panic(err)
			}
			reply(obj{"access_token": "test-only", "id_token": msg + "." + enc(signature), "token_type": "Bearer", "refresh_token": "test-refresh", "expires_in": 3600})
		case "/userinfo":
			reply(obj{"sub": "test-user", "email": email, "email_verified": true})
		default:
			http.NotFound(w, r)
		}
	}))
}

func serveFixture(t *testing.T, addr string, handler http.Handler) {
	t.Helper()
	l, err := net.Listen("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	s := &http.Server{Handler: handler}
	t.Cleanup(func() { s.Close() })
	go func() { _ = s.Serve(l) }()
}

// Simulate only the private mesh authority rewrite. No caller or environment
// setting can select a non-loopback destination in this fixture.
type privateProxy struct{ transport *http.Transport }

func (p privateProxy) RoundTrip(r *http.Request) (*http.Response, error) {
	if r.URL.Scheme != "http" || r.URL.Host != "homelab-oauth2-proxy.homelab.svc.cluster.local" {
		return nil, errors.New("unexpected fixture target")
	}
	q := r.Clone(r.Context())
	q.Host = "mcp.fixture.invalid"
	q.URL.Host = "127.0.0.1:4180"
	return p.transport.RoundTrip(q)
}

// Started only in the runner's network-disabled Docker namespace. Use actual
// startup checks, middleware, PostgreSQL grants, browser and Pomerium image.
func TestPomerium(t *testing.T) {
	if os.Getenv("POMERIUM_ISOLATED_FIXTURE") != "1" {
		t.Skip("run scripts/validation/test-pomerium.sh")
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	fixtureOIDC(t)
	transport := &http.Transport{}
	prev := http.DefaultTransport
	http.DefaultTransport = privateProxy{transport}
	defer func() { http.DefaultTransport = prev; transport.CloseIdleConnections() }()
	t.Setenv("MCP_OAUTH_ENABLED", "true")
	t.Setenv("MCP_OAUTH_PROVIDER", "pomerium")
	t.Setenv("MCP_OAUTH_DATABASE_URL", "postgres://mcp_oauth_runtime:fixture@127.0.0.1:5432/mcp_oauth_test?sslmode=disable")
	t.Setenv("MCP_OAUTH_ISSUER_URL", "https://mcp.fixture.invalid")
	t.Setenv("MCP_OAUTH_COOKIE_AUTH_URL", "http://homelab-oauth2-proxy.homelab.svc.cluster.local/oauth2/auth")
	if err := postgresutil.Init(ctx, map[string]postgresutil.PostgresConfig{"default": {Host: "127.0.0.1", Port: "5432", User: "mcp_oauth_runtime", Password: "fixture", Database: "mcp_oauth_test", SSLMode: "disable"}}); err != nil {
		t.Fatal(err)
	}
	external := http.NewServeMux()
	if err := registerMCPOAuth(ctx, external); err != nil {
		t.Fatal(err)
	}
	external.HandleFunc("/api/auth/status", authStatusHandler)
	external.HandleFunc("/index.html", func(w http.ResponseWriter, r *http.Request) {
		if r.Host != "mcp.fixture.invalid" || r.Header.Get("Cookie") != "" || r.Header.Get("Authorization") != "" || r.Header.Get("X-Forwarded-Email") != "" {
			http.Error(w, "unexpected UI headers", 400)
			return
		}
		w.Write([]byte("Fixture UI"))
	})
	app := api.NewAuthMiddleware(api.AuthOptions{OIDCEmailHeader: "X-Forwarded-Email", Validator: validateIdentityEmail})(external)
	serveFixture(t, "127.0.0.1:9081", app)
	serveFixture(t, "127.0.0.1:18765", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/callback" || r.Referer() != "" {
			http.Error(w, "unexpected callback", 400)
			return
		}
		w.Write([]byte("Returned to client"))
	}))
	edge := http.NewServeMux()
	target, _ := url.Parse("http://127.0.0.1:4180")
	proxy := httputil.NewSingleHostReverseProxy(target)
	proxy.Transport = transport
	edge.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		r.Header.Set("X-Forwarded-Proto", "https")
		proxy.ServeHTTP(w, r)
	})
	edge.Handle("/mcp-oauth/", app)
	edge.Handle("/.well-known/oauth-authorization-server", app)
	// This fixture driver invokes the private authority directly like the
	// gateway and MCP. The real route is restricted to those mesh callers.
	edge.Handle(mcpauth.CheckPath, app)
	https := httptest.NewUnstartedServer(edge)
	https.Listener.Close()
	l, err := net.Listen("tcp", "127.0.0.1:443")
	if err != nil {
		t.Fatal(err)
	}
	https.Listener = l
	https.StartTLS()
	defer https.Close()
	cmd := exec.CommandContext(ctx, "node", "/browser.cjs")
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	if err := cmd.Run(); err != nil {
		t.Fatal(err)
	}
}
