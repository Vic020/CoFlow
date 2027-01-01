package httpapi

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"reflect"
	"testing"
	"time"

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

// Keep the stored revision ahead of both the app and database clocks for
// every operation. An old event must never make a stale editor current.
func TestReportRevisionAcrossMutations(t *testing.T) {
	type obj = map[string]any
	repo, svc := identityFixture(t)
	h := NewWithConfig(repo, Config{Identity: svc, BootstrapToken: testBootstrapToken})
	owner := &authClient{t: t, h: h}
	owner.call("POST", "/api/v1/auth/bootstrap", obj{"email": "owner@example.test", "password": "synthetic-clock-owner", "name": "Owner", "team_name": "Team"}, 201)
	user := owner.call("GET", "/api/v1/auth/me", nil, 200)["user"].(obj)["id"]
	doc := owner.call("POST", "/api/v1/reports", obj{"title": "Draft", "source_id": "clock"}, 200)
	id := doc["id"].(string)
	path := "/api/v1/reports/" + id
	var previous time.Time
	if err := repo.Pool().QueryRow(t.Context(), "UPDATE reports SET updated_at=clock_timestamp()+interval '1 hour' WHERE id=$1 RETURNING updated_at", id).Scan(&previous); err != nil {
		t.Fatal(err)
	}
	check := func(action string, changed bool) {
		t.Helper()
		var at time.Time
		if err := repo.Pool().QueryRow(t.Context(), "SELECT updated_at FROM reports WHERE id=$1", id).Scan(&at); err != nil {
			t.Fatal(err)
		}
		want := previous
		if changed {
			want = want.Add(time.Microsecond)
		}
		if !at.Equal(want) {
			t.Fatalf("%s: got %s, want %s", action, at, want)
		}
		previous = at
	}
	c := owner.call("POST", path+"/comments", obj{"body": "Comment"}, 201)
	check("comment", true)
	cp := path + "/comments/" + c["id"].(string)
	for _, target := range []string{cp, path} {
		if target == path {
			task := owner.call("POST", "/api/v1/collaborations", obj{"report_id": id, "assignee_id": user, "title": "Review"}, 201)
			check("create collaboration", true)
			owner.call("PATCH", "/api/v1/collaborations/"+task["id"].(string), obj{"status": "done"}, 200)
			check("update collaboration", true)
		}
		deletion := obj{"expected_updated_at": previous}
		for i := range 2 {
			owner.call("DELETE", target, deletion, 200)
			check("delete", i == 0)
		}
		for i := range 2 {
			owner.call("POST", target+"/restore", nil, 200)
			check("restore", i == 0)
		}
		owner.call("POST", conditionalReports, obj{"source_id": "clock", "title": "stale", "expected_updated_at": deletion["expected_updated_at"]}, 409)
		check("conflict", false)
	}
}

// Detail must be the matching row of a stable list, including empty discussions,
// nested replies, tied timestamps and hidden rows, without reading other teams.
func TestReportDetailMatchesList(t *testing.T) {
	type obj = map[string]any
	repo, svc := identityFixture(t)
	h := NewWithConfig(repo, Config{Identity: svc, BootstrapToken: testBootstrapToken})
	owner := &authClient{t: t, h: h}
	owner.call("POST", "/api/v1/auth/bootstrap", obj{"email": "viewer@example.test", "password": "synthetic-list-owner", "name": "Viewer", "team_name": "Reports"}, 201)
	const root = "/api/v1/reports"
	var first, hidden string
	for index, source := range []string{"blank", "single", "thread", "hidden"} {
		r := owner.call("POST", root, obj{"source_id": source, "title": source}, 200)
		id := r["id"].(string)
		path := root + "/" + id
		parent := ""
		for i := range index {
			c := owner.call("POST", path+"/comments", obj{"body": "Synthetic reply", "parent_id": parent}, 201)
			if i == 0 {
				parent = c["id"].(string)
			}
		}
		switch source {
		case "blank":
			first = id
		case "thread":
			if _, err := repo.Pool().Exec(t.Context(), `UPDATE comments SET created_at='2026-01-01 10:11:12.345678+00' WHERE report_id=$1`, id); err != nil {
				t.Fatal(err)
			}
		case "hidden":
			hidden = id
			owner.call("DELETE", path+"/comments/"+parent, nil, 200)
		}
	}
	rows := owner.call("GET", root, nil, 200)["items"].([]any)
	if len(rows) != 4 {
		t.Fatalf("got %d reports", len(rows))
	}
	for _, v := range rows {
		id := v.(obj)["id"].(string)
		detail := owner.call("GET", root+"/"+id, nil, 200)
		if !reflect.DeepEqual(v, detail) {
			t.Fatalf("different detail and list: %#v, %#v", v, detail)
		}
	}
	if _, err := repo.Detail(t.Context(), "unrelated-team", first); err != store.ErrNotFound {
		t.Fatal("cross-team report accessible", err)
	}
	v := owner.call("GET", root+"/"+hidden, nil, 200)
	owner.call("DELETE", root+"/"+hidden, obj{"expected_updated_at": v["updated_at"]}, 200)
	owner.call("GET", root+"/"+hidden, nil, 404)
}
