package httpapi

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"reflect"
	"slices"
	"strings"
	"testing"
)

func TestTokenScopeEditJSON(t *testing.T) {
	const valid = `"scopes":["reports:read"],"expected_scopes":["reports:read"]`
	for _, input := range []string{
		`{}`, `[]`, `null`, `{"scopes":["reports:read"]}`,
		`{"expected_scopes":["reports:read"],"scopes":null}`,
		`{` + valid + `,"scopes":["todos:read"]}`,
		`{` + valid + `,"confirm_expansion":false,"confirm_expansion":true}`,
		`{` + valid + `,"confirm_expansion":null}`,
		`{` + valid + `,"confirm_expansion":"true"}`,
		`{` + valid + `,"name":"replacement"}`,
		`{` + valid + `}{}`,
	} {
		var v tokenScopeEdit
		if v.decode(strings.NewReader(input)) {
			t.Errorf("accepted malformed edit %s", input)
		}
	}
}

func TestPersonalTokenScopeEdit(t *testing.T) {
	repo, service := identityFixture(t)
	h := NewWithConfig(repo, Config{Identity: service, BootstrapToken: testBootstrapToken})
	type obj = map[string]any
	owner := &authClient{t: t, h: h}
	member := &authClient{t: t, h: h}
	owner.call("POST", "/api/v1/auth/bootstrap", obj{
		"email": "owner@example.test", "name": "Owner", "password": "synthetic-owner-pass", "team_name": "Team",
	}, 201)
	invite := owner.call("POST", "/api/v1/invites", obj{"email": "member@example.test"}, 201)
	member.call("POST", "/api/v1/auth/accept-invite", obj{
		"token": invite["token"], "name": "Member", "password": "synthetic-member-pass",
	}, 200)
	first := []string{"reports:read", "reports:write"}
	issued := member.call("POST", "/api/v1/tokens", obj{"name": "Member token", "scopes": first}, 201)
	original := issued["token"].(obj)
	path := "/api/v1/tokens/" + original["id"].(string)
	agent := &authClient{t: t, h: h, token: issued["credential"].(string)}
	agent.call("GET", "/api/v1/todos", nil, 403)
	expand := obj{"expected_scopes": first, "scopes": []string{"reports:read", "todos:read"}, "confirm_expansion": true}
	(&authClient{t: t, h: h}).call("PATCH", path, expand, 401)
	agent.call("PATCH", path, expand, 403)
	owner.call("PATCH", path, expand, 404) // Even an administrator cannot modify a member's token.
	team := member.call("GET", "/api/v1/auth/me", nil, 200)["current_team"]
	member.call("POST", "/api/v1/teams", obj{"name": "Second team"}, 201)
	member.call("PATCH", path, expand, 404)
	member.call("POST", "/api/v1/auth/team", obj{"team_id": team}, 200)
	for _, scope := range [][]string{
		{}, {"activity:read"}, {"reports:read", "unknown"}, {"todos:read", "milestones:write"},
	} {
		member.call("PATCH", path, obj{"scopes": scope, "expected_scopes": first, "confirm_expansion": true}, 400)
	}
	member.call("PATCH", path, obj{"expected_scopes": []string{}, "scopes": first}, 400)
	member.call("PATCH", path, obj{"expected_scopes": first, "scopes": expand["scopes"]}, 400)
	agent.call("GET", "/api/v1/todos", nil, 403)

	// Exchange a write for a read on another module, using the same raw credential.
	expand["expected_scopes"] = []string{"reports:write", "reports:read"}
	edited := member.call("PATCH", path, expand, 200)
	want := []any{"reports:read", "todos:read"}
	if len(edited) != 2 || edited["id"] != original["id"] || !reflect.DeepEqual(edited["scopes"], want) {
		t.Fatal("unexpected edit response fields or scopes")
	}
	member.call("PATCH", path, expand, 409)
	agent.call("GET", "/api/v1/todos", nil, 200)
	agent.call("POST", "/api/v1/reports", nil, 403)
	if !reflect.DeepEqual(agent.call("GET", "/api/v1/meta", nil, 200)["scopes"], want) {
		t.Fatal("original token did not pick up the new permissions")
	}
	listed := member.call("GET", "/api/v1/tokens", nil, 200)["items"].([]any)[0].(obj)
	for _, field := range []string{"id", "name", "prefix", "expires_at", "created_at"} {
		if listed[field] != original[field] {
			t.Fatalf("changed %s when editing scopes", field)
		}
	}
	if !reflect.DeepEqual(listed["scopes"], want) {
		t.Fatal("list did not show new permissions")
	}
	shrink := obj{"expected_scopes": want, "scopes": []string{"reports:read"}}
	member.call("PATCH", path, shrink, 200)
	agent.call("GET", "/api/v1/todos", nil, 403)
	agent.call("GET", "/api/v1/reports", nil, 200)
	member.call("DELETE", path, nil, 200)
	member.call("PATCH", path, expand, 404)
	agent.call("GET", "/api/v1/meta", nil, 401)

	expired := owner.call("POST", "/api/v1/tokens", obj{"name": "Expired"}, 201)["token"].(obj)["id"].(string)
	if _, err := repo.Pool().Exec(t.Context(), "UPDATE agent_tokens SET expires_at=now() WHERE id=$1", expired); err != nil {
		t.Fatal(err)
	}
	owner.call("PATCH", "/api/v1/tokens/"+expired, expand, 404)
}

func TestTokenScopeConcurrentEdits(t *testing.T) {
	repo, service := identityFixture(t)
	h := NewWithConfig(repo, Config{Identity: service, BootstrapToken: testBootstrapToken})
	owner := &authClient{t: t, h: h}
	owner.call("POST", "/api/v1/auth/bootstrap", map[string]any{
		"email": "editor@example.test", "name": "Editor", "password": "synthetic-editor-pass", "team_name": "Team",
	}, 201)
	issued := owner.call("POST", "/api/v1/tokens", map[string]any{"name": "Permanent", "never_expires": true}, 201)
	token := issued["token"].(map[string]any)
	start := make(chan struct{})
	results := make(chan int, 2)
	for _, scope := range []string{"milestones:read", "todos:read"} {
		body, _ := json.Marshal(map[string]any{"scopes": []string{scope}, "expected_scopes": token["scopes"], "confirm_expansion": true})
		req := httptest.NewRequest("PATCH", "/api/v1/tokens/"+token["id"].(string), bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.AddCookie(owner.cookie)
		go func() {
			<-start
			w := httptest.NewRecorder()
			h.ServeHTTP(w, req)
			results <- w.Code
		}()
	}
	close(start)
	a, b := <-results, <-results
	if !(a == 200 && b == 409 || a == 409 && b == 200) {
		t.Fatalf("concurrent edits: want one success and one conflict, got %d and %d", a, b)
	}
	if owner.call("GET", "/api/v1/tokens", nil, 200)["items"].([]any)[0].(map[string]any)["expires_at"] != nil {
		t.Fatal("permanent token gained an expiration")
	}
}

func TestCLITokenScopeReview(t *testing.T) {
	type obj = map[string]any
	owner, guest, repo := assistantFixture(t, "read_workspace", nil)
	agent := agentWithScopes(owner, "reports:read")
	other := agentWithScopes(owner, "reports:read")
	const requests = "/api/v1/cli/requests"
	const command = "auth permissions"
	meta := agent.call("GET", "/api/v1/meta", nil, 200)
	user, team := meta["current_user"].(string), meta["team"].(obj)["id"].(string)
	tokenID, ok := meta["token_id"].(string)
	if !ok || len(tokenID) != 32 || !slices.Contains(meta["agent_capabilities"].([]any), any("token-permissions-v1")) {
		t.Fatal("missing personal token metadata")
	}
	if owner.call("GET", "/api/v1/meta", nil, 200)["token_id"] != nil {
		t.Fatal("token ID returned for browser session")
	}
	path := "/tokens/" + tokenID
	initial := []string{"reports:read"}
	expanded := []string{"reports:read", "todos:read"}
	add := obj{"scopes": expanded, "expected_scopes": initial, "confirm_expansion": true}
	remove := obj{"scopes": initial, "expected_scopes": expanded, "confirm_expansion": false}
	draft := func(body any) obj {
		return obj{"command": command, "server": "https://coflow.example", "method": "PATCH", "path": path,
			"user_id": user, "team_id": team, "body": body}
	}
	marshal := func(v any) []byte {
		t.Helper()
		data, err := json.Marshal(v)
		if err != nil {
			t.Fatal(err)
		}
		return data
	}
	register := func(body any) string {
		t.Helper()
		v := agent.call("POST", requests, draft(body), 201)
		if v["status"] != "pending" || len(v) != 5 {
			t.Fatal("unexpected pending receipt")
		}
		return v["request_id"].(string)
	}
	check := func(id, status string) {
		t.Helper()
		v := agent.call("GET", requests+"/"+id, nil, 200)
		if v["status"] != status || v["body"] != nil || v["scopes"] != nil || v["token_id"] != nil {
			t.Fatalf("wanted status %s without payload, got %v", status, v["status"])
		}
	}
	confirm := func(actor *authClient, id string, body any, want int) {
		t.Helper()
		req := httptest.NewRequest("PATCH", "/api/v1"+path, bytes.NewReader(marshal(body)))
		if actor.cookie != nil {
			req.AddCookie(actor.cookie)
		}
		if actor.token != "" {
			req.Header.Set("Authorization", "Bearer "+actor.token)
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-CoFlow-CLI-User", user)
		req.Header.Set("X-CoFlow-CLI-Team", team)
		req.Header.Set("X-CoFlow-CLI-Command", command)
		req.Header.Set("X-CoFlow-CLI-Request", id)
		res := httptest.NewRecorder()
		actor.h.ServeHTTP(res, req)
		if res.Code != want {
			t.Fatalf("confirmation got HTTP %d, want %d", res.Code, want)
		}
	}
	owner.call("POST", requests, draft(add), 403)
	other.call("POST", requests, draft(add), 403)
	agent.call("PATCH", "/api/v1"+path, add, 403)
	agent.call("POST", requests, draft(remove), 409)
	duplicate := json.RawMessage(`{"scopes":["reports:write"],"scopes":["reports:read","todos:read"],"expected_scopes":["reports:read"],"confirm_expansion":true}`)
	for _, invalid := range []any{
		duplicate,
		obj{"expected_scopes": initial, "scopes": expanded},
		obj{"expected_scopes": initial, "scopes": expanded, "confirm_expansion": false},
		obj{"expected_scopes": initial, "scopes": initial, "confirm_expansion": false},
		obj{"expected_scopes": initial, "scopes": []string{"todos:write"}, "confirm_expansion": true},
		obj{"expected_scopes": initial, "scopes": []string{"reports:read", "todos:read", "todos:read"}, "confirm_expansion": true},
		obj{"expected_scopes": initial, "scopes": expanded, "confirm_expansion": true, "expires_in_days": 7},
	} {
		agent.call("POST", requests, draft(invalid), 400)
	}
	outer := marshal(draft(add))
	agent.call("POST", requests, json.RawMessage(append([]byte(`{"path":"/tokens/other",`), outer[1:]...)), 400)
	agent.call("POST", requests, json.RawMessage(append([]byte(`{"unexpected":true,`), outer[1:]...)), 400)

	id := register(add)
	agent.call("GET", "/api/v1/todos", nil, 403)
	other.call("GET", requests+"/"+id, nil, 404)
	confirm(agent, id, add, 409)
	confirm(guest, id, add, 409)
	confirm(owner, id, duplicate, 400)
	confirm(owner, id, remove, 409)
	check(id, "pending")
	rejection := draft(add)
	rejection["request_id"], rejection["status"], rejection["review_url"] = id, "pending", "https://coflow.example/credentials?tab=review"
	owner.call("POST", requests+"/"+id+"/reject", rejection, 200)
	confirm(owner, id, add, 409)
	check(id, "rejected")
	agent.call("GET", "/api/v1/todos", nil, 403)

	id, stale := register(add), register(add)
	confirm(owner, id, add, 200)
	check(id, "succeeded")
	confirm(owner, id, add, 409)
	confirm(owner, stale, add, 409)
	check(stale, "failed")
	agent.call("GET", "/api/v1/todos", nil, 200)
	other.call("GET", "/api/v1/todos", nil, 403)
	agent.call("POST", requests, draft(obj{"expected_scopes": expanded, "scopes": initial}), 400)
	agent.call("POST", requests, draft(obj{"expected_scopes": expanded, "scopes": initial, "confirm_expansion": true}), 400)
	id = register(remove)
	confirm(owner, id, remove, 200)
	check(id, "succeeded")
	agent.call("GET", "/api/v1/todos", nil, 403)
	confirm(owner, stale, add, 409)
	id = register(add)
	if _, err := repo.Pool().Exec(t.Context(), "UPDATE cli_requests SET expires_at=now() WHERE id=$1", id); err != nil {
		t.Fatal(err)
	}
	confirm(owner, id, add, 409)
	check(id, "expired")
	id = register(add)
	owner.call("DELETE", "/api/v1"+path, nil, 200)
	confirm(owner, id, add, 409)
	agent.call("POST", requests, draft(add), 401)
}
