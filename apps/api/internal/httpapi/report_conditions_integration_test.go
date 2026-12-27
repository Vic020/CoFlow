package httpapi

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"reflect"
	"testing"

	"coflow/api/internal/store"
)

const conditionalReports = "/api/v1/reports/conditional"

func reportConditionFixture(t *testing.T) (*authClient, func(...string) *authClient) {
	t.Helper()
	repo, svc := identityFixture(t)
	h := NewWithConfig(repo, Config{Identity: svc, BootstrapToken: testBootstrapToken})
	owner := &authClient{t: t, h: h}
	owner.call("POST", "/api/v1/auth/bootstrap", map[string]any{
		"email": "reports@example.test", "name": "Editor", "password": "synthetic-reports-password", "team_name": "Report QA",
	}, 201)
	return owner, func(scopes ...string) *authClient {
		v := owner.call("POST", "/api/v1/tokens", map[string]any{"name": "Synthetic writer", "scopes": scopes}, 201)
		return &authClient{t: t, h: h, token: v["credential"].(string)}
	}
}

func TestConditionalReportContract(t *testing.T) {
	type obj = map[string]any
	owner, token := reportConditionFixture(t)
	writer := token("reports:read", "reports:write")
	create := obj{"source_id": "daily", "title": "First", "create_only": true}
	token("reports:read").call("POST", conditionalReports, create, 403)
	const timestamp = "2026-01-02T03:04:05Z"
	for _, fields := range []obj{
		{"source_id": "daily"},
		{"create_only": true},
		{"source_id": " ", "expected_updated_at": timestamp},
		{"source_id": "daily", "create_only": false},
		{"source_id": "daily", "create_only": "true"},
		{"source_id": "daily", "expected_updated_at": "yesterday"},
		{"source_id": "daily", "expected_updated_at": timestamp, "create_only": true},
	} {
		fields["title"] = "Invalid condition"
		writer.call("POST", conditionalReports, fields, 400)
	}
	writer.call("POST", conditionalReports, obj{"source_id": "daily", "title": "Missing", "expected_updated_at": timestamp}, 409)
	if len(owner.call("GET", "/api/v1/reports", nil, 200)["items"].([]any)) != 0 {
		t.Fatal("rejected requests created a report")
	}
	saved := writer.call("POST", conditionalReports, create, 200)
	writer.call("POST", conditionalReports, create, 409)

	// Existing callers may opt in to either condition or keep using plain upsert.
	const legacy = "/api/v1/reports"
	writer.call("POST", legacy, create, 409)
	change := obj{"source_id": "daily", "title": "Second", "expected_updated_at": saved["updated_at"]}
	updated := writer.call("POST", legacy, change, 200)
	if updated["id"] != saved["id"] || updated["updated_at"] == saved["updated_at"] {
		t.Fatal("conditional update did not advance the original report")
	}
	writer.call("POST", legacy, change, 409)
	plain := writer.call("POST", legacy, obj{"source_id": "daily", "title": "Third"}, 200)
	if plain["id"] != saved["id"] || plain["title"] != "Third" {
		t.Fatal("unconditional upsert stopped working")
	}
}

func TestConditionalReportConcurrentWrites(t *testing.T) {
	type obj = map[string]any
	owner, token := reportConditionFixture(t)
	a := token("reports:read", "reports:write")
	b := token("reports:read", "reports:write")
	// Two independent clients first race to create, then update the same revision.
	race := func(expected any) obj {
		t.Helper()
		start := make(chan struct{})
		responses := make(chan *httptest.ResponseRecorder, 2)
		for i, client := range []*authClient{a, b} {
			input := obj{"source_id": "shared", "title": []string{"Left", "Right"}[i]}
			if expected == nil {
				input["create_only"] = true
			} else {
				input["expected_updated_at"] = expected
				input["body"] = "Revised"
			}
			raw, err := json.Marshal(input)
			if err != nil {
				t.Fatal(err)
			}
			req := httptest.NewRequest("POST", conditionalReports, bytes.NewReader(raw))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("Authorization", "Bearer "+client.token)
			go func() {
				w := httptest.NewRecorder()
				<-start
				client.h.ServeHTTP(w, req)
				responses <- w
			}()
		}
		close(start)
		success, conflict := <-responses, <-responses
		if success.Code == 409 {
			success, conflict = conflict, success
		}
		if success.Code != 200 || conflict.Code != 409 {
			t.Fatalf("concurrent requests returned %d and %d, want one success and one conflict", success.Code, conflict.Code)
		}
		var winner obj
		if err := json.Unmarshal(success.Body.Bytes(), &winner); err != nil {
			t.Fatal(err)
		}
		return winner
	}
	first := race(nil)
	second := race(first["updated_at"])
	items := owner.call("GET", "/api/v1/reports", nil, 200)["items"].([]any)
	if len(items) != 1 || first["id"] != second["id"] || first["updated_at"] == second["updated_at"] {
		t.Fatal("concurrent writes did not advance exactly one report")
	}
	current := items[0].(obj)
	if current["title"] != second["title"] || current["updated_at"] != second["updated_at"] || current["body"] != "Revised" {
		t.Fatal("stored report differs from the winning response")
	}
	history := owner.call("GET", "/api/v1/reports/"+first["id"].(string)+"/history", nil, 200)["items"].([]any)
	if len(history) != 2 {
		t.Fatalf("got %d history entries for two successful writes", len(history))
	}
}

func TestConditionalReportTodoRollbackAndReplay(t *testing.T) {
	type obj = map[string]any
	owner, token := reportConditionFixture(t)
	agent := token("reports:read", "reports:write", "todos:read", "todos:write")
	reportOnly := token("reports:read", "reports:write")
	task := owner.call("POST", "/api/v1/todos", obj{
		"title": "Check delivery", "column_id": "backlog", "source_id": store.ID(), "operation_id": store.ID(),
	}, 200)
	id := task["id"].(string)
	initial := agent.call("POST", conditionalReports, obj{"source_id": "delivery", "title": "Draft", "create_only": true}, 200)
	path := "/api/v1/reports/" + initial["id"].(string)
	edited := owner.call("PUT", path, obj{"title": "Human edit", "body": "Keep this", "expected_updated_at": initial["updated_at"]}, 200)
	joint := obj{
		"source_id": "delivery", "title": "Ready", "operation_id": store.ID(), "expected_updated_at": initial["updated_at"],
		"todo_ids": []string{id}, "todo_moves": []obj{{"id": id, "column_id": "review", "expected_revision": task["revision"]}},
	}
	snapshot := func() obj {
		return obj{
			"report":         owner.call("GET", path, nil, 200),
			"history":        owner.call("GET", path+"/history", nil, 200)["items"],
			"task":           owner.call("GET", "/api/v1/todos/"+id, nil, 200),
			"board_revision": owner.call("GET", "/api/v1/todo-board", nil, 200)["revision"],
		}
	}
	before := snapshot()
	agent.call("POST", conditionalReports, joint, 409)
	if !reflect.DeepEqual(snapshot(), before) {
		t.Fatal("stale joint operation changed the human edit, report history or task board")
	}
	joint["expected_updated_at"] = edited["updated_at"]
	reportOnly.call("POST", conditionalReports, joint, 403)
	saved := agent.call("POST", conditionalReports, joint, 200)
	after := snapshot()
	if after["task"].(obj)["column_id"] != "review" || after["report"].(obj)["title"] != "Ready" ||
		!reflect.DeepEqual(after["report"].(obj)["todo_ids"], []any{id}) {
		t.Fatal("joint operation did not update and link the report and task")
	}
	// The saved receipt wins over the now-stale timestamp only for an exact replay.
	replayed := agent.call("POST", conditionalReports, joint, 200)
	if replayed["id"] != saved["id"] || replayed["updated_at"] != saved["updated_at"] {
		t.Fatal("exact replay did not return the original result")
	}
	reportOnly.call("POST", conditionalReports, joint, 403)
	joint["expected_updated_at"] = saved["updated_at"]
	agent.call("POST", conditionalReports, joint, 409)
	delete(joint, "expected_updated_at")
	agent.call("POST", "/api/v1/reports", joint, 409)
	joint["create_only"] = true
	agent.call("POST", conditionalReports, joint, 409)
	if !reflect.DeepEqual(snapshot(), after) {
		t.Fatal("retry or operation ID reuse changed the committed report or task")
	}
}
