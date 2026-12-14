package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func agentWithScopes(c *authClient, scopes ...string) *authClient {
	c.t.Helper()
	issued := c.call("POST", "/api/v1/tokens", map[string]any{"name": "Synthetic", "scopes": scopes}, 201)
	return &authClient{t: c.t, h: c.h, token: issued["credential"].(string)}
}

// Registering or polling a review must never spend model quota. A lost response
// must not cause another model call, even with a newly approved CLI receipt.
func TestCLIChatReceipt(t *testing.T) {
	calls := 0
	owner, config, _ := chatRuntimeFixture(t, func(*http.Request) (*http.Response, error) {
		calls++
		switch calls {
		case 1:
			return &http.Response{StatusCode: 429, Header: http.Header{"Retry-After": {"60"}}, Body: http.NoBody}, nil
		case 2:
			return nil, context.DeadlineExceeded
		case 3:
			return &http.Response{StatusCode: 429, Body: http.NoBody}, nil
		default:
			return modelReply(map[string]any{"role": "assistant", "content": "Private test reply"}), nil
		}
	})
	agent := agentWithScopes(owner, "todos:read")
	meta := agent.call("GET", "/api/v1/meta", nil, 200)
	user, team := meta["current_user"].(string), meta["team"].(map[string]any)["id"].(string)
	const path = "/api/v1/cli/requests"
	body := map[string]any{"config_id": config, "request_id": "cli-synthetic-turn", "message": "Reply only"}
	raw, _ := json.Marshal(body)
	draft := map[string]any{"command": "ai chat", "method": "POST", "path": "/assistant/chat", "body": body, "user_id": user, "team_id": team}
	for i, tc := range []struct {
		accept, state string
		code, count   int
	}{
		{"application/json", "failed", 400, 1},
		{"text/event-stream", "failed", 400, 2},
		{"application/json", "succeeded", 200, 4}, // Short rate limit, then one automatic retry.
		{"application/json", "succeeded", 200, 4}, // Already completed turn.
	} {
		before := calls
		id := agent.call("POST", path, draft, 201)["request_id"].(string)
		if receipt := agent.call("GET", path+"/"+id, nil, 200); receipt["status"] != "pending" || calls != before {
			t.Fatal("pending review invoked the model")
		}
		for _, want := range []int{tc.code, 409} {
			req := httptest.NewRequest("POST", "/api/v1/assistant/chat", bytes.NewReader(raw))
			req.AddCookie(owner.cookie)
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("Accept", tc.accept)
			req.Header.Set("X-CoFlow-CLI-User", user)
			req.Header.Set("X-CoFlow-CLI-Team", team)
			req.Header.Set("X-CoFlow-CLI-Command", "ai chat")
			req.Header.Set("X-CoFlow-CLI-Request", id)
			res := httptest.NewRecorder()
			owner.h.ServeHTTP(res, req)
			if res.Code != want {
				t.Fatalf("attempt %d: got %d, want %d: %s", i, res.Code, want, res.Body.String())
			}
			receipt := agent.call("GET", path+"/"+id, nil, 200)
			result := receipt["result"].(map[string]any)
			if receipt["status"] != tc.state || result["http_status"] != float64(tc.code) || len(result) != 2 || calls != tc.count {
				t.Fatalf("attempt %d: %v, provider calls %d", i, receipt, calls)
			}
		}
	}
}

func TestCLIRequestReceipt(t *testing.T) {
	owner, guest, repo := assistantFixture(t, "read_workspace", nil)
	for _, scopes := range [][]string{{"activity:read"}, {"reports:read", "activity:write"}} {
		owner.call("POST", "/api/v1/tokens", map[string]any{"name": "Missing dependency", "scopes": scopes}, 400)
	}
	agent := agentWithScopes(owner, "reports:read")
	meta := agent.call("GET", "/api/v1/meta", nil, 200)
	user, team := meta["current_user"].(string), meta["team"].(map[string]any)["id"].(string)
	const path = "/api/v1/cli/requests"
	body := map[string]any{"name": "Synthetic approval"}
	draft := map[string]any{"command": "catalog create", "method": "POST", "path": "/catalog/project", "body": body, "user_id": user, "team_id": team}
	register := func() string {
		v := agent.call("POST", path, draft, 201)
		if v["status"] != "pending" || v["body"] != nil {
			t.Fatal(v)
		}
		return v["request_id"].(string)
	}
	status := func(id, want string) map[string]any {
		t.Helper()
		v := agent.call("GET", path+"/"+id, nil, 200)
		if v["status"] != want {
			t.Fatal(v)
		}
		return v
	}
	execute := func(id string, input any) int {
		b, _ := json.Marshal(input)
		r := httptest.NewRequest("POST", "/api/v1/catalog/project", bytes.NewReader(b))
		r.AddCookie(owner.cookie)
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("X-CoFlow-CLI-User", user)
		r.Header.Set("X-CoFlow-CLI-Team", team)
		r.Header.Set("X-CoFlow-CLI-Command", "catalog create")
		r.Header.Set("X-CoFlow-CLI-Request", id)
		w := httptest.NewRecorder()
		owner.h.ServeHTTP(w, r)
		return w.Code
	}
	id := register()
	status(id, "pending")
	status(id, "pending")
	agentWithScopes(owner, "reports:read").call("GET", path+"/"+id, nil, 404)
	agentWithScopes(guest, "reports:read").call("GET", path+"/"+id, nil, 404)
	guest.call("POST", "/api/v1/teams", map[string]any{"name": "Synthetic other space"}, 201)
	agentWithScopes(guest, "reports:read").call("GET", path+"/"+id, nil, 404)
	agent.call("POST", path+"/"+id+"/reject", draft, 403)
	if got := execute(id, map[string]any{"name": "Other"}); got != 409 {
		t.Fatal(got)
	}
	status(id, "pending")
	results := make(chan int, 2)
	for i := 0; i < 2; i++ {
		go func() { results <- execute(id, body) }()
	}
	a, b := <-results, <-results
	if !(a == 201 && b == 409 || a == 409 && b == 201) {
		t.Fatal(a, b)
	}
	for i := 0; i < 2; i++ {
		result := status(id, "succeeded")["result"].(map[string]any)
		if len(result) != 2 || result["http_status"] != float64(201) || result["ok"] != true {
			t.Fatal(result)
		}
	}
	owner.call("POST", path+"/"+id+"/reject", draft, 409)
	id = register()
	owner.call("POST", path+"/"+id+"/reject", draft, 200)
	if execute(id, body) != 409 {
		t.Fatal("rejected request replayed")
	}
	status(id, "rejected")
	id = register()
	if _, err := repo.Pool().Exec(t.Context(), "UPDATE cli_requests SET expires_at=now()-interval '1 minute' WHERE id=$1", id); err != nil {
		t.Fatal(err)
	}
	if execute(id, body) != 409 {
		t.Fatal("expired request replayed")
	}
	status(id, "expired")
	draft["body"] = map[string]any{"name": ""}
	id = register()
	if got := execute(id, draft["body"]); got != 400 {
		t.Fatal(got)
	}
	status(id, "failed")
	id = register()
	if _, err := repo.Pool().Exec(t.Context(), "UPDATE cli_requests SET state='executing',decided_at=now()-interval '16 minutes' WHERE id=$1", id); err != nil {
		t.Fatal(err)
	}
	status(id, "unknown")
	if execute(id, draft["body"]) != 409 {
		t.Fatal("lost acknowledgement caused a replay")
	}
	draft["body"] = body
	id = register()
	draft["path"] = "/catalog/project?bad=1"
	agent.call("POST", path, draft, 400)
	if _, err := repo.Pool().Exec(t.Context(), "UPDATE agent_tokens SET revoked_at=now() WHERE id=(SELECT token_id FROM cli_requests WHERE id=$1)", id); err != nil {
		t.Fatal(err)
	}
	if execute(id, body) != 409 {
		t.Fatal("revoked request executed")
	}
	agent.call("GET", path+"/"+id, nil, 401)
}
