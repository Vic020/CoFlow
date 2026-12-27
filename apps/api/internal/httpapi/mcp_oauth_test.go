package httpapi

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"coflow/api/internal/assistant"
	"coflow/api/internal/db"
	"coflow/api/internal/identity"
	"coflow/api/internal/store"
)

const (
	mcpBase        = "/api/v1/assistant/mcp"
	mcpResourceURL = "https://mcp.example.test/read"
	issuerURL      = "https://issuer.example.test"
	mockCallback   = "https://app.example.test" + mcpCallback
)

type oauthMock struct {
	t                                    *testing.T
	challenge, refreshFailure, tool      string
	exchanges, refreshes, calls          int
	revoked                              []string
	noRefresh, rejectMCP, failRevocation bool
}

func (m *oauthMock) response(status int, body string) (*http.Response, error) {
	return &http.Response{StatusCode: status, Header: http.Header{"Content-Type": []string{"application/json"}}, Body: io.NopCloser(strings.NewReader(body))}, nil
}

func (m *oauthMock) RoundTrip(r *http.Request) (*http.Response, error) {
	t := m.t
	if r.URL.Host == "models.example.test" {
		return fakeModel(m.tool, map[string]any{}).Transport.RoundTrip(r)
	}
	if r.URL.RawQuery != "" || r.Header.Get("Cookie") != "" || r.URL.String() != mcpResourceURL && r.Header.Get("Authorization") != "" {
		t.Fatal("credential escaped its intended audience")
	}
	switch r.URL.String() {
	case mcpResourceURL:
		if r.Method == "GET" {
			if r.Header.Get("Authorization") != "" {
				t.Fatal("authenticated discovery")
			}
			resp, _ := m.response(401, "")
			resp.Header.Set("WWW-Authenticate", `Bearer resource_metadata="https://mcp.example.test/prm", scope="read"`)
			return resp, nil
		}
		if m.rejectMCP {
			return m.response(401, "")
		}
		if r.Header.Get("Authorization") != fmt.Sprintf("Bearer grant-access-%d", m.refreshes) {
			t.Fatal("incorrect MCP authorization")
		}
		var rpc struct {
			ID     int
			Method string
			Params struct{ Name string }
		}
		if err := json.NewDecoder(r.Body).Decode(&rpc); err != nil {
			t.Fatal(err)
		}
		result := "{}"
		switch rpc.Method {
		case "initialize":
			result = `{"protocolVersion":"2025-11-25"}`
		case "tools/list":
			result = `{"tools":[{"name":"lookup","inputSchema":{"type":"object","properties":{}},"annotations":{"readOnlyHint":true}},{"name":"write","inputSchema":{"type":"object"},"annotations":{"readOnlyHint":true,"destructiveHint":true}}]}`
		case "notifications/initialized":
			return m.response(202, "")
		case "tools/call":
			if rpc.Params.Name != "lookup" {
				t.Fatal("unapproved tool executed")
			}
			m.calls++
			result = `{"content":[{"type":"text","text":"synthetic answer"}]}`
		default:
			t.Fatal("unexpected rpc method")
		}
		return m.response(200, fmt.Sprintf(`{"jsonrpc":"2.0","id":%d,"result":%s}`, rpc.ID, result))
	case "https://mcp.example.test/prm":
		return m.response(200, `{"resource":"https://mcp.example.test/read","authorization_servers":["https://issuer.example.test"]}`)
	case issuerURL + "/.well-known/oauth-authorization-server":
		return m.response(200, `{"issuer":"https://issuer.example.test","authorization_endpoint":"https://issuer.example.test/authorize","token_endpoint":"https://issuer.example.test/token","revocation_endpoint":"https://issuer.example.test/revoke","authorization_response_iss_parameter_supported":true,"code_challenge_methods_supported":["S256"]}`)
	case issuerURL + "/token", issuerURL + "/revoke":
		if r.Method != "POST" || r.ParseForm() != nil || r.PostForm.Get("client_id") != "coflow-public" {
			t.Fatal("invalid client")
		}
		if r.URL.Path == "/revoke" {
			hint := r.PostForm.Get("token_type_hint")
			if r.PostForm.Get("token") != fmt.Sprintf("grant-%s-%d", strings.TrimSuffix(hint, "_token"), m.refreshes) {
				t.Fatal("revoke did not use rotated token")
			}
			m.revoked = append(m.revoked, hint)
			if m.failRevocation {
				return m.response(503, "")
			}
			return m.response(200, "")
		}
		if r.PostForm.Get("resource") != mcpResourceURL {
			t.Fatal("missing resource binding")
		}
		switch r.PostForm.Get("grant_type") {
		case "authorization_code":
			challenge := sha256.Sum256([]byte(r.PostForm.Get("code_verifier")))
			if base64.RawURLEncoding.EncodeToString(challenge[:]) != m.challenge || r.PostForm.Get("code") != "grant-code" || r.PostForm.Get("redirect_uri") != mockCallback {
				t.Fatal("PKCE exchange mismatch")
			}
			m.exchanges++
		case "refresh_token":
			if r.PostForm.Get("refresh_token") != fmt.Sprintf("grant-refresh-%d", m.refreshes) {
				t.Fatal("stale refresh token")
			}
			switch m.refreshFailure {
			case "rejected":
				return m.response(400, `{"error":"invalid_grant"}`)
			case "transient":
				return m.response(503, `{"error":"temporary"}`)
			}
			m.refreshes++
		default:
			t.Fatal("invalid grant type")
		}
		token := map[string]any{"access_token": fmt.Sprintf("grant-access-%d", m.refreshes), "token_type": "Bearer", "expires_in": "3600"}
		if !m.noRefresh {
			token["refresh_token"] = fmt.Sprintf("grant-refresh-%d", m.refreshes)
		}
		raw, _ := json.Marshal(token)
		return m.response(200, string(raw))
	}
	t.Fatal("unexpected HTTP destination")
	return nil, nil
}

func oauthFixture(t *testing.T) (*authClient, *authClient, *store.Postgres, *oauthMock) {
	t.Helper()
	t.Setenv("COFLOW_WEB_ORIGIN", "https://app.example.test/")
	owner, member, repo := assistantFixture(t, "find_todos", map[string]any{})
	m := &oauthMock{t: t}
	owner.h = NewWithConfig(repo, Config{Identity: identity.New(repo.Pool()), AIEncryptionKey: base64.StdEncoding.EncodeToString(make([]byte, 32)), AIClient: &http.Client{Transport: m}})
	member.h = owner.h
	return owner, member, repo, m
}

func mcpConfig(scope string) map[string]any {
	return map[string]any{"name": "Read issues", "scope": scope, "url": mcpResourceURL, "auth_type": "oauth", "oauth_client_id": "coflow-public"}
}
func (m *oauthMock) start(c *authClient, id string, revision int) url.Values {
	t := m.t
	v := c.call("POST", mcpBase+"/"+id+"/oauth/start", map[string]any{"expected_revision": revision}, 200)
	u, err := url.Parse(v["authorization_url"].(string))
	if err != nil || u.Host != "issuer.example.test" || u.Path != "/authorize" {
		t.Fatal("unexpected authorization server")
	}
	q := u.Query()
	if q.Get("code_challenge_method") != "S256" || len(q.Get("state")) != 43 || q.Get("resource") != mcpResourceURL || q.Get("scope") != "read" || q.Get("redirect_uri") != mockCallback || q.Has("code_verifier") {
		t.Fatal("incorrect authorization request")
	}
	m.challenge = q.Get("code_challenge")
	return url.Values{"code": {"grant-code"}, "state": {q.Get("state")}, "iss": {issuerURL}}
}
func oauthCallback(c *authClient, q url.Values, want string) {
	c.t.Helper()
	r := httptest.NewRequest("GET", mcpCallback+"?"+q.Encode(), nil)
	r.AddCookie(c.cookie)
	w := httptest.NewRecorder()
	c.h.ServeHTTP(w, r)
	if w.Code != 303 || w.Header().Get("Location") != "/assistant?mcp_oauth="+want || w.Header().Get("Referrer-Policy") != "no-referrer" || strings.Contains(w.Body.String(), q.Get("state")) {
		c.t.Fatalf("callback did not redirect to %s", want)
	}
}
func mcpStatus(c *authClient, id, status string) map[string]any {
	c.t.Helper()
	rows := c.call("GET", mcpBase, nil, 200)["items"].([]any)
	raw, _ := json.Marshal(rows)
	if bytes.Contains(raw, []byte("grant-")) {
		c.t.Fatal("credential returned to browser")
	}
	for _, item := range rows {
		v := item.(map[string]any)
		if v["id"] == id {
			if v["oauth_status"] != status {
				c.t.Fatalf("expected %s, got %s", status, v["oauth_status"])
			}
			return v
		}
	}
	c.t.Fatal("missing MCP connection")
	return nil
}

func TestMCPOAuthBrowserLifecycle(t *testing.T) {
	owner, member, repo, m := oauthFixture(t)
	ctx := t.Context()
	team := mcpConfig("team")
	member.call("POST", mcpBase, team, 403)
	id := owner.call("POST", mcpBase, team, 200)["id"].(string)
	base := mcpBase + "/" + id
	if mcpStatus(member, id, "disconnected")["editable"] != false {
		t.Fatal("member can edit team connection")
	}
	for _, op := range []string{"start", "refresh", "disconnect", "revoke"} {
		member.call("POST", base+"/oauth/"+op, map[string]any{"expected_revision": 1}, 403)
	}
	q := m.start(owner, id, 1)
	oauthCallback(member, q, "failed")
	second := &authClient{t: t, h: owner.h}
	second.call("POST", "/api/v1/auth/login", map[string]any{"email": "assistant-owner@example.test", "password": "synthetic-password-123"}, 200)
	oauthCallback(second, q, "failed")
	oauthCallback(owner, q, "connected")
	oauthCallback(owner, q, "failed")
	if m.exchanges != 1 {
		t.Fatal("callback replay")
	}
	var secret []byte
	if err := repo.Pool().QueryRow(ctx, `SELECT secret FROM assistant_mcp_connections WHERE id=$1`, id).Scan(&secret); err != nil || len(secret) < 32 || bytes.Contains(secret, []byte("grant-")) {
		t.Fatal("grant was not sealed", err)
	}
	current := mcpStatus(owner, id, "connected")
	if current["oauth_refreshable"] != true || current["oauth_revocable"] != true {
		t.Fatal("issuer capabilities missing")
	}
	current["url"] = "https://changed.example.test/"
	owner.call("POST", mcpBase, current, 400)
	verified := owner.call("POST", base+"/verify", nil, 200)
	if len(verified["tools"].([]any)) != 1 || len(verified["approved_tools"].([]any)) != 0 {
		t.Fatal("read-only review missing")
	}
	owner.call("POST", base+"/approve", map[string]any{"expected_revision": 3, "tools": []string{"write"}}, 400)
	owner.call("POST", base+"/approve", map[string]any{"expected_revision": 3, "tools": []string{"lookup"}}, 200)
	owner.call("POST", base+"/oauth/refresh", map[string]any{"expected_revision": 4}, 200)
	owner.call("POST", base+"/oauth/disconnect", map[string]any{"expected_revision": 1}, 409)
	if _, err := repo.Pool().Exec(ctx, `UPDATE assistant_mcp_connections SET oauth_expires_at=now()-interval '1 second' WHERE id=$1`, id); err != nil {
		t.Fatal(err)
	}
	mcpStatus(member, id, "expired")
	m.tool = "mcp_" + identity.Hash(id + ":lookup")[:24]
	config := configureAI(member, "personal")
	ask := func(want int) {
		member.call("POST", "/api/v1/assistant/chat", map[string]any{"request_id": "mcp-" + store.ID(), "config_id": config, "message": "Read approved issue", "mcp_ids": []string{id}}, want)
	}
	ask(200)
	if m.refreshes != 2 || m.calls != 1 {
		t.Fatalf("refreshes %d calls %d", m.refreshes, m.calls)
	}
	revoked := owner.call("POST", base+"/oauth/revoke", map[string]any{"expected_revision": 4}, 200)
	if revoked["revocation_confirmed"] != true || strings.Join(m.revoked, ",") != "refresh_token,access_token" {
		t.Fatal("remote revocation failed")
	}
	revoked = mcpStatus(member, id, "revoked")
	if revoked["verified_at"] != nil || len(revoked["approved_tools"].([]any)) != 0 {
		t.Fatal("stale approval retained")
	}
	ask(400)
	owner.call("POST", base+"/verify", nil, 400)
	if m.calls != 1 {
		t.Fatal("revoked tool called")
	}
}

func TestMCPOAuthIsolationExpiryAndDisconnect(t *testing.T) {
	owner, member, repo, m := oauthFixture(t)
	ctx := t.Context()
	m.noRefresh = true
	id := owner.call("POST", mcpBase, mcpConfig("personal"), 200)["id"].(string)
	base := mcpBase + "/" + id
	if len(member.call("GET", mcpBase, nil, 200)["items"].([]any)) != 0 {
		t.Fatal("personal connection visible to teammate")
	}
	member.call("POST", base+"/oauth/start", map[string]any{"expected_revision": 1}, 400)
	q := m.start(owner, id, 1)
	q.Set("iss", "https://different.example.test")
	oauthCallback(owner, q, "failed")
	q = m.start(owner, id, 1)
	q.Set("error", "access_denied")
	oauthCallback(owner, q, "cancelled")
	q = m.start(owner, id, 1)
	if _, err := repo.Pool().Exec(ctx, `UPDATE assistant_mcp_oauth_flows SET expires_at=now()-interval '1 minute'`); err != nil {
		t.Fatal(err)
	}
	oauthCallback(owner, q, "failed")
	if m.exchanges != 0 {
		t.Fatal("untrusted code exchanged")
	}
	oauthCallback(owner, m.start(owner, id, 1), "connected")
	m.rejectMCP = true
	owner.call("POST", base+"/verify", nil, 400)
	m.rejectMCP = false
	mcpStatus(owner, id, "expired")
	owner.call("POST", base+"/verify", nil, 400)
	owner.call("POST", base+"/oauth/disconnect", map[string]any{"expected_revision": 2}, 200)
	if len(m.revoked) != 0 {
		t.Fatal("local disconnect called issuer")
	}
	mcpStatus(owner, id, "disconnected")
	owner.call("POST", base+"/verify", nil, 400)
	q = m.start(owner, id, 3)
	s := identity.New(repo.Pool())
	u, err := s.Q.UserByEmail(ctx, "assistant-owner@example.test")
	if err != nil {
		t.Fatal(err)
	}
	other, err := s.Q.CreateTeam(ctx, db.CreateTeamParams{ID: store.ID(), Name: "Other"})
	if err != nil {
		t.Fatal(err)
	}
	if err = s.Q.CreateMembership(ctx, db.CreateMembershipParams{TeamID: other.ID, UserID: u.ID, Role: "admin"}); err != nil {
		t.Fatal(err)
	}
	owner.call("POST", "/api/v1/auth/team", map[string]any{"team_id": other.ID}, 200)
	oauthCallback(owner, q, "failed")
	if len(owner.call("GET", mcpBase, nil, 200)["items"].([]any)) != 0 {
		t.Fatal("connection visible in another team")
	}
}

func TestMCPOAuthRemoteFailureSafety(t *testing.T) {
	owner, _, _, m := oauthFixture(t)
	id := owner.call("POST", mcpBase, mcpConfig("personal"), 200)["id"].(string)
	base := mcpBase + "/" + id + "/oauth/"
	oauthCallback(owner, m.start(owner, id, 1), "connected")
	rev := map[string]any{"expected_revision": 2}
	m.refreshFailure = "transient"
	owner.call("POST", base+"refresh", rev, 400)
	mcpStatus(owner, id, "connected")
	m.refreshFailure = "rejected"
	owner.call("POST", base+"refresh", rev, 400)
	mcpStatus(owner, id, "revoked")
	oauthCallback(owner, m.start(owner, id, 3), "connected")
	m.failRevocation = true
	r := owner.call("POST", base+"revoke", map[string]any{"expected_revision": 4}, 200)
	if r["revocation_confirmed"] != false {
		t.Fatal("unconfirmed remote revocation reported success")
	}
	mcpStatus(owner, id, "revoked")
}

func TestMCPOAuthConcurrentRefresh(t *testing.T) {
	owner, _, repo, m := oauthFixture(t)
	ctx := t.Context()
	id := owner.call("POST", mcpBase, mcpConfig("personal"), 200)["id"].(string)
	oauthCallback(owner, m.start(owner, id, 1), "connected")
	p := identity.Principal{Kind: "session", Role: "admin"}
	if err := repo.Pool().QueryRow(ctx, `SELECT team_id,owner_id FROM assistant_mcp_connections WHERE id=$1`, id).Scan(&p.TeamID, &p.UserID); err != nil {
		t.Fatal(err)
	}
	// Hold the connection row until both callers have read the original grant.
	tx, err := repo.Pool().Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, `SELECT 1 FROM assistant_mcp_connections WHERE id=$1 FOR UPDATE`, id); err != nil {
		t.Fatal(err)
	}
	svc := assistant.Service{Pool: repo.Pool(), Key: base64.StdEncoding.EncodeToString(make([]byte, 32)), Client: &http.Client{Transport: m}}
	results := make(chan error, 2)
	for range 2 {
		go func() { _, err := svc.RefreshMCPOAuth(ctx, p, id, 2); results <- err }()
	}
	deadline := time.Now().Add(5 * time.Second)
	for {
		var waiting int
		err = tx.QueryRow(ctx, `SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE 'SELECT id,name,url,revision,%FOR UPDATE'`).Scan(&waiting)
		if err != nil {
			t.Fatal(err)
		}
		if waiting >= 2 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("both refresh requests did not reach the lock")
		}
		if _, err = tx.Exec(ctx, "SELECT pg_stat_clear_snapshot()"); err != nil {
			t.Fatal(err)
		}
		time.Sleep(10 * time.Millisecond)
	}
	if err = tx.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err = <-results; err != nil {
			t.Fatal(err)
		}
	}
	if m.refreshes != 1 {
		t.Fatal("refresh token spent multiple times")
	}
}

func TestMCPOAuthCallbackOrigin(t *testing.T) {
	for _, origin := range []string{"http://app.example.test", "https://user@app.example.test", "https://example.test/path", "https://example.test?bad", "https://example.test#fragment"} {
		t.Setenv("COFLOW_WEB_ORIGIN", origin)
		if mcpRedirect() != "" {
			t.Fatal("invalid callback allowed")
		}
	}
	for _, origin := range []string{"https://app.example.test", "http://127.0.0.1:3103", "http://localhost:3103"} {
		t.Setenv("COFLOW_WEB_ORIGIN", origin)
		if mcpRedirect() != origin+mcpCallback {
			t.Fatal("valid callback rejected")
		}
	}
}

func TestMCPBearerNotReusedAcrossDestinations(t *testing.T) {
	owner, _, repo := assistantFixture(t, "find_todos", map[string]any{})
	seen := []string{}
	client := &http.Client{Transport: modelTransport(func(r *http.Request) (*http.Response, error) {
		seen = append(seen, r.Header.Get("Authorization"))
		return &http.Response{StatusCode: 401, Body: io.NopCloser(strings.NewReader(""))}, nil
	})}
	owner.h = NewWithConfig(repo, Config{Identity: identity.New(repo.Pool()), AIEncryptionKey: base64.StdEncoding.EncodeToString(make([]byte, 32)), AIClient: client})
	c := owner.call("POST", mcpBase, map[string]any{"name": "Bearer", "scope": "personal", "url": mcpResourceURL, "token": "synthetic-token"}, 200)
	if c["token"] != nil || c["auth_type"] != "bearer" {
		t.Fatal("legacy bearer incompatibility")
	}
	path := mcpBase + "/" + c["id"].(string) + "/verify"
	owner.call("POST", path, nil, 400)
	c["name"] = "Rename"
	c = owner.call("POST", mcpBase, c, 200)
	owner.call("POST", path, nil, 400)
	c["url"] = "https://changed.example.test"
	owner.call("POST", mcpBase, c, 200)
	owner.call("POST", path, nil, 400)
	if len(seen) != 3 || seen[0] != "Bearer synthetic-token" || seen[1] != seen[0] || seen[2] != "" {
		t.Fatal("bearer retained on changed URI or lost on same URI")
	}
}

// Cancel the simulated browser request exactly when the fully-read token
// response is closed. The provider has already rotated or rejected the grant.
type cancelGrantBody struct {
	io.ReadCloser
	cancel context.CancelFunc
}

func (b cancelGrantBody) Close() error {
	err := b.ReadCloser.Close()
	b.cancel()
	return err
}

func TestMCPOAuthPersistsGrantAfterBrowserCancellation(t *testing.T) {
	owner, _, repo, m := oauthFixture(t)
	id := owner.call("POST", mcpBase, mcpConfig("personal"), 200)["id"].(string)
	p := identity.Principal{Kind: "session", Role: "admin"}
	if err := repo.Pool().QueryRow(t.Context(), `SELECT team_id,owner_id FROM assistant_mcp_connections WHERE id=$1`, id).Scan(&p.TeamID, &p.UserID); err != nil {
		t.Fatal(err)
	}
	svc := assistant.Service{Pool: repo.Pool(), Key: base64.StdEncoding.EncodeToString(make([]byte, 32))}
	exchangeContext := func() context.Context {
		ctx, cancel := context.WithCancel(t.Context())
		t.Cleanup(cancel)
		svc.Client = &http.Client{Transport: modelTransport(func(r *http.Request) (*http.Response, error) {
			if r.URL.String() != issuerURL+"/token" || r.Context().Err() != nil {
				t.Fatal("unexpected exchange")
			}
			resp, err := m.RoundTrip(r)
			if err != nil {
				return nil, err
			}
			resp.Body = cancelGrantBody{ReadCloser: resp.Body, cancel: func() {
				cancel()
				if r.Context().Err() != context.Canceled {
					t.Fatal("provider request detached from browser")
				}
			}}
			return resp, nil
		})}
		return ctx
	}
	params := m.start(owner, id, 1)
	if status := svc.FinishMCPOAuth(exchangeContext(), p, identity.Hash(owner.cookie.Value), mockCallback, params); status != "connected" {
		t.Fatalf("callback returned %s", status)
	}
	mcpStatus(owner, id, "connected")
	if _, err := svc.RefreshMCPOAuth(exchangeContext(), p, id, 2); err != nil {
		t.Fatal(err)
	}
	// The next exchange checks that the new, rotated token was actually saved.
	m.refreshFailure = "rejected"
	if _, err := svc.RefreshMCPOAuth(exchangeContext(), p, id, 2); err == nil {
		t.Fatal("issuer rejection ignored")
	}
	mcpStatus(owner, id, "revoked")
	var cleared bool
	if err := repo.Pool().QueryRow(t.Context(), `SELECT octet_length(secret)=0 AND NOT oauth_refreshable AND revision=3 FROM assistant_mcp_connections WHERE id=$1`, id).Scan(&cleared); err != nil || !cleared {
		t.Fatal("rejected grant was retained", err)
	}
}
