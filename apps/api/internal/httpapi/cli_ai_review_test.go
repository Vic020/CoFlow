package httpapi

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"net/url"
	"slices"
	"testing"
)

type cliAIReviewer struct {
	browser, agent, otherToken *authClient
	user, team                 string
}

func newCLIAIReviewer(browser *authClient) cliAIReviewer {
	browser.t.Helper()
	agent := agentWithScopes(browser, "todos:read")
	meta := agent.call("GET", "/api/v1/meta", nil, 200)
	if !slices.Contains(meta["agent_capabilities"].([]any), any("ai-review-v1")) {
		browser.t.Fatal("missing AI browser review capability")
	}
	return cliAIReviewer{
		browser: browser, agent: agent, otherToken: agentWithScopes(browser, "todos:read"),
		user: meta["current_user"].(string), team: meta["team"].(map[string]any)["id"].(string),
	}
}

// Only the reviewing browser receives the business response. The originating
// token can read the status again after a lost response, but cannot replay it.
func (r cliAIReviewer) review(command, method, path string, body map[string]any, want int) map[string]any {
	t := r.browser.t
	t.Helper()
	const requests = "/api/v1/cli/requests"
	r.agent.call(method, "/api/v1"+path, body, 403)
	draft := map[string]any{"command": command, "method": method, "path": path, "team_id": r.team, "user_id": r.user}
	var raw []byte
	if body != nil {
		draft["body"] = body
		raw, _ = json.Marshal(body)
	}
	pending := r.agent.call("POST", requests, draft, 201)
	id := pending["request_id"].(string)
	poll := requests + "/" + id
	for _, receipt := range []map[string]any{pending, r.agent.call("GET", poll, nil, 200)} {
		if len(receipt) != 5 || receipt["status"] != "pending" || receipt["request_id"] != id || receipt["command"] != command || receipt["created_at"] == nil || receipt["expires_at"] == nil {
			t.Fatalf("%s: unexpected pending receipt", command)
		}
	}
	r.otherToken.call("GET", poll, nil, 404)
	execute := func(payload []byte, code int) map[string]any {
		t.Helper()
		req := httptest.NewRequest(method, "/api/v1"+path, bytes.NewReader(payload))
		req.AddCookie(r.browser.cookie)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-CoFlow-CLI-User", r.user)
		req.Header.Set("X-CoFlow-CLI-Team", r.team)
		req.Header.Set("X-CoFlow-CLI-Command", command)
		req.Header.Set("X-CoFlow-CLI-Request", id)
		w := httptest.NewRecorder()
		r.browser.h.ServeHTTP(w, req)
		if w.Code != code {
			t.Fatalf("%s: got HTTP %d, want %d", command, w.Code, code)
		}
		var result map[string]any
		if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		return result
	}
	if body != nil {
		execute([]byte(`{"expected_revision":999}`), 409)
	}
	out := execute(raw, want)
	r.otherToken.call("GET", poll, nil, 404)
	state := "failed"
	if want == 200 {
		state = "succeeded"
	}
	for attempt := range 2 {
		if attempt == 1 {
			execute(raw, 409)
		}
		receipt := r.agent.call("GET", poll, nil, 200)
		result, _ := receipt["result"].(map[string]any)
		if len(receipt) != 7 || receipt["request_id"] != id || receipt["command"] != command || receipt["status"] != state ||
			receipt["created_at"] != pending["created_at"] || receipt["expires_at"] != pending["expires_at"] || receipt["decided_at"] == nil ||
			len(result) != 2 || result["ok"] != (want == 200) || result["http_status"] != float64(want) {
			t.Fatalf("%s: unexpected receipt after attempt %d", command, attempt+1)
		}
	}
	return out
}

func TestCLIAIBudgetReview(t *testing.T) {
	owner, member, _ := assistantFixture(t, "read_workspace", nil)
	admin, guest := newCLIAIReviewer(owner), newCLIAIReviewer(member)
	id := configureAI(owner, "team")
	shared := "/assistant/configs/" + id + "/budget"
	private := "/assistant/configs/" + configureAI(owner, "personal") + "/budget"
	admin.review("ai budget-show", "GET", private, nil, 404)
	guest.review("ai budget-show", "GET", private, nil, 404)
	change := map[string]any{"limit": 27, "expected_revision": 1}
	guest.review("ai budget-set", "PUT", shared, change, 403)
	admin.review("ai budget-set", "PUT", shared, change, 200)
	admin.review("ai budget-set", "PUT", shared, change, 409)
	shown := guest.review("ai budget-show", "GET", shared, nil, 200)
	saved := teamBudget(owner, id)
	if shown["limit"] != float64(27) || shown["revision"] != float64(2) || shown["used"] != float64(1) || len(shown) != len(saved) {
		t.Fatal("browser did not receive the current team budget")
	}
	for key, value := range saved {
		if shown[key] != value {
			t.Fatalf("budget readback mismatch for %s", key)
		}
	}
}

func TestCLIAIMCPOAuthReview(t *testing.T) {
	owner, member, _, issuer := oauthFixture(t)
	admin, guest := newCLIAIReviewer(owner), newCLIAIReviewer(member)
	id := owner.call("POST", mcpBase, mcpConfig("team"), 200)["id"].(string)
	action := func(r cliAIReviewer, name string, revision, want int) map[string]any {
		t.Helper()
		return r.review("ai mcp-oauth-"+name, "POST", "/assistant/mcp/"+id+"/oauth/"+name, map[string]any{"expected_revision": revision}, want)
	}
	for _, name := range []string{"start", "refresh", "disconnect", "revoke"} {
		action(guest, name, 1, 403)
	}
	connect := func(revision int) {
		t.Helper()
		result := action(admin, "start", revision, 200)
		u, err := url.Parse(result["authorization_url"].(string))
		if err != nil || u.Host != "issuer.example.test" || u.Query().Get("state") == "" {
			t.Fatal("missing browser authorization URL")
		}
		// CLI success acknowledges the start only. Grant exchange still needs
		// a callback in the same browser session.
		mcpStatus(owner, id, "disconnected")
		issuer.challenge = u.Query().Get("code_challenge")
		oauthCallback(owner, url.Values{"state": {u.Query().Get("state")}, "iss": {issuerURL}, "code": {"grant-code"}}, "connected")
		mcpStatus(member, id, "connected")
	}
	connect(1)
	action(admin, "refresh", 2, 200)
	action(admin, "disconnect", 2, 200)
	mcpStatus(member, id, "disconnected")
	if issuer.refreshes != 1 || len(issuer.revoked) != 0 {
		t.Fatal("refresh replay or unexpected remote revocation")
	}
	connect(3)
	result := action(admin, "revoke", 4, 200)
	mcpStatus(member, id, "revoked")
	if issuer.exchanges != 2 || result["revocation_confirmed"] != true || !slices.Equal(issuer.revoked, []string{"refresh_token", "access_token"}) {
		t.Fatal("expected one remote revocation of both grants")
	}
}

func TestCLIAITrackedMetadata(t *testing.T) {
	for _, tc := range []struct {
		command, body string
		ok            bool
	}{
		{"ai mcp-create", `{"name":"Metrics","scope":"team","url":"https://mcp.example.test/tools","auth_type":"oauth","oauth_client_id":"public"}`, true},
		{"ai mcp-create", `{"token":"synthetic"}`, false},
		{"ai mcp-create", `{"url":"https://mcp.example.test/tools?code=synthetic"}`, false},
		{"ai mcp-create", `{"oauth_issuer":"https://user@example.test"}`, false},
		{"ai mcp-oauth-start", `{"expected_revision":1,"state":"synthetic"}`, false},
		{"ai mcp-oauth-refresh", `{"expected_revision":1,"refresh_token":"synthetic"}`, false},
		{"ai budget-set", `{"expected_revision":1,"limit":0}`, true},
		{"ai budget-set", `{"expected_revision":1,"limit":0,"token":"synthetic"}`, false},
		{"ai config-change", `{"api_key":"synthetic"}`, false},
		{"ai config-create", `{"Verification_Token":"synthetic"}`, false},
		{"ai web-config-verify", `{"client_secret":"synthetic"}`, false},
		{"ai config-change", `{"model":"example","expected_revision":1}`, true},
		{"ai chat", `{"message":"budget question"}`, true},
	} {
		d := cliDraft{Command: tc.command, Body: json.RawMessage(tc.body)}
		if _, err := d.fingerprint(); (err == nil) != tc.ok {
			t.Errorf("unexpected tracked metadata decision for %s, expected allowed=%t", tc.command, tc.ok)
		}
	}
}
