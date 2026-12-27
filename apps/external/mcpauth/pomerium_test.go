package mcpauth

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
)

func TestPomeriumAuthority(t *testing.T) {
	s := &Server{Store: &Postgres{}, CheckCookie: func(context.Context, string) (string, error) { return "", ErrDenied }}
	for _, target := range []string{
		"https://foreign.example/oauth2/auth",
		"http://other.homelab.svc.cluster.local/oauth2/auth",
		"http://homelab-oauth2-proxy.homelab.svc.cluster.local/oauth2/auth?next=evil",
	} {
		u, _ := url.Parse(target)
		if s.UsePomerium(u) == nil || s.pomerium != nil {
			t.Fatal("accepted unexpected issuer connection")
		}
	}
}

func TestPomeriumCallbackBinding(t *testing.T) {
	const callback = "https://client.example/return"
	const issuer = "https://mcp.example.test"
	const query = "?code=opaque&state=state&iss=" + issuer
	for _, destination := range []string{
		callback + query,
		"https://other.example/return" + query,
		callback + "/extra" + query,
		callback + "?code=opaque&state=other&iss=" + issuer,
		callback + "?code=opaque&state=state",
		callback + query + "&code=second",
		callback + query + "&error=access_denied",
	} {
		upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path != "/.pomerium/mcp/authorize" || r.Header.Get("Cookie") != "_pomerium=fixture" {
				t.Error("unexpected private request")
			}
			w.Header().Set("Location", destination)
			w.WriteHeader(http.StatusFound)
		}))
		client := upstream.Client()
		client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
		p := pomeriumIssuer{base: upstream.URL, client: client}
		code, err := p.authorize(t.Context(), Authorization{Redirect: callback, State: "state"}, "_pomerium=fixture", issuer)
		upstream.Close()
		if destination == callback+query {
			if err != nil || code != "opaque" {
				t.Fatal("valid callback rejected")
			}
		} else if !errors.Is(err, ErrDenied) || code != "" {
			t.Fatal("accepted an unbound issuer callback")
		}
	}
}
