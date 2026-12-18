package httpapi

import (
	"coflow/api/internal/store"
	"testing"
)

func TestTodoRecurrenceScopeAndCalendar(t *testing.T) {
	type obj = map[string]any
	args := obj{"title": "Newsletter", "column_id": "backlog", "schedule": obj{"kind": "date-range", "start_date": "2026-12-14", "end_date": "2026-12-15"}, "repeat": obj{"frequency": "weekly", "weekdays": []int{1, 4}, "until": "2026-12-24"}}
	owner, guest, _ := assistantFixture(t, "propose_todo", args)
	project := owner.call("POST", "/api/v1/catalog/project", obj{"name": "Team", "state": "active"}, 201)["id"].(string)
	args["project_id"] = project
	cfg := configureAI(owner, "personal")
	result := proposal(owner, cfg)
	action := result["turn"].(obj)["actions"].([]any)[0].(obj)
	if dates, ok := action["payload"].(obj)["repeat_dates"].([]any); !ok || len(dates) != 4 {
		t.Fatalf("preview: %v", action)
	}
	const todos = "/api/v1/todos"
	const ms = "/api/v1/milestones"
	const cal = "/api/v1/calendar/schedule?timezone=UTC&from=2026-12-01&to=2027-01-01"
	const events = "/api/v1/calendar/events"
	rows := func(path string) []any { return owner.call("GET", path, nil, 200)["items"].([]any) }
	if len(rows(todos)) != 0 {
		t.Fatal("preview created tasks")
	}
	for i := 0; i < 2; i++ {
		owner.call("POST", "/api/v1/assistant/actions/"+action["id"].(string), obj{"decision": "confirm"}, 200)
	}
	if len(rows(todos)) != 4 || len(rows(cal)) != 4 || len(rows(ms)) != 0 {
		t.Fatal("expected four standalone occurrences")
	}
	series := ""
	byDay := map[string]obj{}
	for _, item := range rows(todos) {
		task := item.(obj)
		occ := task["recurrence"].(obj)
		if series == "" {
			series = occ["series_id"].(string)
		}
		if occ["series_id"] != series || task["title"] != "Newsletter" {
			t.Fatal("inconsistent series")
		}
		byDay[occ["original"].(string)] = task
	}
	task := byDay["2026-12-17"]
	if task["schedule"].(obj)["end_date"] != "2026-12-18" {
		t.Fatal("lost duration")
	}
	id := task["id"].(string)
	for _, item := range rows(cal) {
		if item.(obj)["series_id"] != series {
			t.Fatal("missing Gantt key")
		}
	}
	spec := obj{"kind": "campaign", "project_id": project, "title": "Target", "metric": "Posts", "target": 6, "aggregate": "sum", "start": "2026-12-01", "end": "2026-12-31", "todo_ids": []string{id}}
	m := owner.call("POST", ms, obj{"change": obj{"action": "create", "spec": spec}, "operation_id": store.ID()}, 200)
	query := cal + "&milestone=" + m["id"].(string)
	if len(rows(query)) != 2 {
		t.Fatal("binding should include one occurrence and one milestone")
	}
	record := func(todo string, status int) {
		owner.call("POST", ms, obj{"operation_id": store.ID(), "change": obj{"action": "checkin", "id": m["id"], "expected_revision": 1, "point": obj{"date": "2026-12-17", "todo_id": todo, "value": 1}}}, status)
	}
	record(byDay["2026-12-21"]["id"].(string), 400)
	record(id, 200)
	ev := owner.call("POST", events, obj{"title": "Send", "kind": "big_day", "project_id": project, "todo_ids": []string{id}, "follow_todo_id": id, "source_id": "send", "operation_id": store.ID()}, 200)
	day := func(event obj) any { return event["schedule"].(obj)["start_date"] }
	if day(ev) != "2026-12-17" || len(rows(query)) != 3 {
		t.Fatal("missing dependent event")
	}
	update := obj{"operation_id": store.ID(), "expected_revision": 1, "schedule": obj{"kind": "date-range", "start_date": "2027-01-07", "end_date": "2027-01-08"}}
	guest.call("PATCH", todos+"/"+id, update, 403)
	moved := owner.call("PATCH", todos+"/"+id, update, 200)
	if comments, ok := moved["comments"].([]any); !ok || len(comments) != 0 {
		t.Fatal("expected an empty discussion after editing a generated task")
	}
	if moved["recurrence"].(obj)["original"] != "2026-12-17" || len(rows(query)) != 1 {
		t.Fatal("modified original slot or left stale calendar entries")
	}
	if len(rows("/api/v1/calendar/schedule?timezone=UTC&from=2027-01-01&to=2027-02-01")) != 2 {
		t.Fatal("linked event did not follow across month boundary")
	}
	single := events + "/" + ev["id"].(string)
	if day(owner.call("GET", single, nil, 200)) != "2027-01-07" {
		t.Fatal("stale event detail")
	}
	snapshot := rows(ms + "?id=" + m["id"].(string))[0].(obj)
	if snapshot["points"].([]any)[0].(obj)["date"] != "2026-12-17" || day(snapshot["todos"].([]any)[0].(obj)) != "2027-01-07" {
		t.Fatal("lost historical observation or stale binding")
	}
	owner.call("PATCH", todos+"/"+id, obj{"operation_id": store.ID(), "expected_revision": 2, "schedule": nil}, 200)
	if owner.call("GET", single, nil, 200)["follow_paused"] != true {
		t.Fatal("missing paused state")
	}
}

func TestTodoRecurrenceEditAndRollback(t *testing.T) {
	type obj = map[string]any
	owner, _, _ := assistantFixture(t, "find_todos", obj{})
	const path = "/api/v1/todos"
	task := owner.call("POST", path, obj{"source_id": "month", "title": "Monthly", "column_id": "backlog", "operation_id": "create", "due_date": "2028-02-01"}, 200)
	schedule := obj{"kind": "date-range", "start_date": "2028-01-31", "end_date": "2028-01-31"}
	id := path + "/" + task["id"].(string)
	in := obj{"action": "edit", "operation_id": "repeat", "expected_revision": 1, "schedule": schedule, "repeat": obj{"frequency": "daily", "until": "2028-12-01"}}
	owner.call("PATCH", id, in, 400)
	if owner.call("GET", id, nil, 200)["revision"] != float64(1) {
		t.Fatal("modified on invalid request")
	}
	in["repeat"] = obj{"frequency": "monthly", "until": "2028-03-31"}
	for i := 0; i < 2; i++ {
		owner.call("PATCH", id, in, 200)
	}
	items := owner.call("GET", path, nil, 200)["items"].([]any)
	if len(items) != 2 {
		t.Fatalf("expected two months, got %d", len(items))
	}
	for _, item := range items {
		v := item.(obj)
		if v["id"] != task["id"] && v["due_date"] != "2028-04-01" {
			t.Fatal("bad due date offset")
		}
	}
	in["expected_revision"] = 2
	in["operation_id"] = "duplicate"
	owner.call("PATCH", id, in, 400)
}
