package mcpauth

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
)

const (
	completePath = "/mcp-oauth/complete"
	receiptName  = "__Host-mcp_approval"
)

var errIssuer = errors.New("Pomerium issuer unavailable")
var pomeriumClient = regexp.MustCompile(`^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$`).MatchString

type pomeriumIssuer struct {
	base   string
	db     *Postgres
	client *http.Client
}

// UsePomerium delegates registration, codes and token issuance. The existing
// registry keeps the application's consent, membership and revocation checks.
// No public Host, redirect or client metadata selects an upstream.
func (s *Server) UsePomerium(proxy *url.URL) error {
	db, ok := s.Store.(*Postgres)
	if !ok || s.CheckCookie == nil || proxy == nil || proxy.String() != "http://homelab-oauth2-proxy.homelab.svc.cluster.local/oauth2/auth" {
		return errors.New("Pomerium requires the private proxy and PostgreSQL consent registry")
	}
	s.pomerium = &pomeriumIssuer{
		db: db, base: "http://" + proxy.Host,
		client: &http.Client{Timeout: 3 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
	}
	return nil
}

func (p *pomeriumIssuer) request(ctx context.Context, path, contentType string, data []byte, headers http.Header) (*http.Response, error) {
	method := "GET"
	if data != nil {
		method = "POST"
	}
	r, err := http.NewRequestWithContext(ctx, method, p.base+path, bytes.NewReader(data))
	if err != nil {
		return nil, errIssuer
	}
	r.Header.Set("Accept", "application/json")
	r.Header.Set("X-Forwarded-Proto", "https")
	if contentType != "" {
		r.Header.Set("Content-Type", contentType)
	}
	for name, values := range headers {
		r.Header[name] = values
	}
	response, err := p.client.Do(r)
	if err != nil {
		return nil, errIssuer
	}
	if response.StatusCode >= 400 {
		response.Body.Close()
		if response.StatusCode >= 500 {
			return nil, errIssuer
		}
		return nil, ErrDenied
	}
	return response, nil
}

func (p *pomeriumIssuer) post(ctx context.Context, path, mime string, data []byte, dst any) error {
	resp, err := p.request(ctx, path, mime, data, nil)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 && resp.StatusCode != 201 {
		return errIssuer
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 16385))
	if err != nil || len(raw) > 16384 || json.Unmarshal(raw, dst) != nil {
		return errIssuer
	}
	return nil
}

func (p *pomeriumIssuer) register(ctx context.Context, c *Client) error {
	return p.db.register(ctx, c, func() (string, error) {
		data, _ := json.Marshal(map[string]any{"client_name": c.Name, "redirect_uris": c.Redirects, "grant_types": []string{"authorization_code", "refresh_token"}, "response_types": []string{"code"}, "token_endpoint_auth_method": "none"})
		var out Client
		if err := p.post(ctx, "/.pomerium/mcp/register", "application/json", data, &out); err != nil {
			return "", err
		}
		if !pomeriumClient(out.ID) {
			return "", errIssuer
		}
		return out.ID, nil
	})
}

// Pomerium removes its session cookie before forwarding the browser POST.
// Atomically convert the approved request into a short-lived, single-use
// receipt. Only the browser can present both the receipt and the original
// Pomerium session on the gateway callback. No approval travels in a URL.
func (s *Server) approvePomerium(w http.ResponseWriter, r *http.Request, email, csrf string) {
	receipt := opaque("")
	tag, err := s.pomerium.db.Pool.Exec(r.Context(), `UPDATE mcp_oauth.authorization
 SET id_hash=$1, expires_at=least(expires_at, now()+interval '1 minute')
 WHERE id_hash=$2 AND csrf_hash=$3 AND email=$4 AND expires_at>now()`,
		"approved:"+digest(receipt), digest(r.PostForm.Get("request")), digest(csrf), email)
	if err != nil {
		failure(w, 503, "temporarily_unavailable")
		return
	}
	if tag.RowsAffected() != 1 {
		failure(w, 403, "invalid_request")
		return
	}
	http.SetCookie(w, &http.Cookie{Name: receiptName, Value: receipt, Path: "/", Secure: true, HttpOnly: true, SameSite: http.SameSiteStrictMode, MaxAge: 60})
	http.Redirect(w, r, completePath, http.StatusSeeOther)
}

func (s *Server) completePomerium(w http.ResponseWriter, r *http.Request) {
	if !method(w, r, "GET") {
		return
	}
	receipt, e1 := r.Cookie(receiptName)
	csrf, e2 := r.Cookie(cookieName)
	session, e3 := r.Cookie("_pomerium")
	if e1 != nil || e2 != nil || e3 != nil || !challengePattern.MatchString(receipt.Value) || !challengePattern.MatchString(csrf.Value) || session.Value == "" || r.URL.RawQuery != "" {
		failure(w, 403, "invalid_request")
		return
	}
	cookie := session.String()
	email, err := s.CheckCookie(r.Context(), cookie)
	if err != nil && !errors.Is(err, ErrDenied) {
		failure(w, 503, "temporarily_unavailable")
		return
	}
	if err != nil || email == "" {
		failure(w, 403, "login_required")
		return
	}
	var code string
	a, err := s.pomerium.db.consume(r.Context(), "approved:"+digest(receipt.Value), digest(csrf.Value), email, true, func(a Authorization) (string, error) {
		c, err := s.pomerium.authorize(r.Context(), a, cookie, s.Issuer)
		if err != nil {
			return "", err
		}
		code = c
		return digest(code), nil
	})
	if err != nil {
		if errors.Is(err, ErrDenied) {
			failure(w, 403, "invalid_request")
		} else {
			failure(w, 503, "temporarily_unavailable")
		}
		return
	}
	http.SetCookie(w, &http.Cookie{Name: receiptName, Path: "/", Secure: true, HttpOnly: true, SameSite: http.SameSiteStrictMode, MaxAge: -1})
	s.redirectClient(w, r, a, code, true)
}

func (p *pomeriumIssuer) authorize(ctx context.Context, a Authorization, cookie, issuer string) (string, error) {
	q := url.Values{"response_type": {"code"}, "scope": {"mcp"}, "state": {a.State}, "client_id": {a.ClientID}, "redirect_uri": {a.Redirect}, "resource": {a.Resource}, "code_challenge_method": {"S256"}, "code_challenge": {a.Challenge}}
	resp, err := p.request(ctx, "/.pomerium/mcp/authorize?"+q.Encode(), "", nil, http.Header{"Cookie": {cookie}})
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	// Extract only the code. Always reconstruct the redirect from our own
	// registered callback, never forward a Location supplied by a remote service.
	dest, err := url.Parse(resp.Header.Get("Location"))
	if err != nil || resp.StatusCode != http.StatusFound {
		return "", errIssuer
	}
	params, err := url.ParseQuery(dest.RawQuery)
	code := params.Get("code")
	if err != nil || !single(params) || code == "" || len(code) > 200 || params.Get("state") != a.State || params.Get("iss") != issuer || params.Has("error") {
		return "", ErrDenied
	}
	for _, key := range []string{"code", "state", "iss"} {
		params.Del(key)
	}
	registered, _ := url.Parse(a.Redirect)
	if dest.Scheme != registered.Scheme || dest.Host != registered.Host || dest.EscapedPath() != registered.EscapedPath() || dest.User != nil || dest.Fragment != "" || params.Encode() != registered.Query().Encode() {
		return "", ErrDenied
	}
	return code, nil
}

func (p *pomeriumIssuer) exchange(ctx context.Context, f url.Values) (string, string, error) {
	params := url.Values{}
	for _, key := range []string{"client_id", "grant_type", "code", "code_verifier", "redirect_uri", "resource", "refresh_token", "scope"} {
		if f.Has(key) {
			params.Set(key, f.Get(key))
		}
	}
	var tokens struct {
		Access  string `json:"access_token"`
		Refresh string `json:"refresh_token"`
		Type    string `json:"token_type"`
	}
	err := p.post(ctx, "/.pomerium/mcp/token", "application/x-www-form-urlencoded", []byte(params.Encode()), &tokens)
	if err != nil {
		return "", "", err
	}
	if !strings.EqualFold(tokens.Type, "bearer") || tokens.Access == "" || len(tokens.Access)+len("Bearer ") >= 200 || tokens.Refresh == "" || len(tokens.Refresh) > 200 {
		return "", "", errIssuer
	}
	return tokens.Access, tokens.Refresh, nil
}

// A valid Pomerium session alone does not confer Labiraus access. The caller
// first checked the hash, family, resource, expiry and current registration.
func (p *pomeriumIssuer) verify(ctx context.Context, token, email string) error {
	resp, err := p.request(ctx, "/oauth2/auth", "", nil, http.Header{"Authorization": {"Bearer " + token}})
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 || email == "" || !strings.EqualFold(strings.TrimSpace(resp.Header.Get("X-Auth-Request-Email")), email) {
		return ErrDenied
	}
	return nil
}
