package httpapi

import (
	"testing"
	"time"

	"coflow/api/internal/store"
)

func TestMilestoneConfirmationRecurrenceAndEvidence(t *testing.T) {
	type obj = map[string]any
	args := obj{}
	owner, guest, _ := assistantFixture(t, "propose_milestone", args)
	project := owner.call("POST", "/api/v1/catalog/project", obj{"name": "Campaign", "state": "active"}, 201)["id"].(string)
	spec := obj{"kind": "campaign", "project_id": project, "title": "Campaign", "metric": "Posts", "target": 6, "aggregate": "sum", "start": "2026-12-01", "end": "2026-12-31"}
	plan := obj{"dates": []string{"2026-12-08", "2026-12-15"}, "steps": []obj{{"title": "Prepare", "offset": -1}, {"title": "Publish", "offset": 0}}}
	args["milestone"] = obj{"action": "create", "spec": spec, "plan": plan}
	const path = "/api/v1/milestones"
	cfg := configureAI(owner, "personal")
	result := proposal(owner, cfg)
	actions, ok := result["turn"].(obj)["actions"].([]any)
	if !ok || len(actions) != 1 {
		t.Fatalf("expected milestone draft, got %v", result["turn"])
	}
	action := "/api/v1/assistant/actions/" + actions[0].(obj)["id"].(string)
	if len(owner.call("GET", path, nil, 200)["items"].([]any)) != 0 || len(owner.call("GET", "/api/v1/todos", nil, 200)["items"].([]any)) != 0 {
		t.Fatal("preview leaked")
	}
	guest.call("POST", action, obj{"decision": "confirm"}, 404)
	approved := owner.call("POST", action, obj{"decision": "confirm"}, 200)
	if approved["state"] != "done" {
		t.Fatalf("confirm failed: %v", approved)
	}
	owner.call("POST", action, obj{"decision": "confirm"}, 200)
	id := approved["result"].(obj)["id"].(string)
	snapshot := func() obj { return owner.call("GET", path+"?id="+id, nil, 200)["items"].([]any)[0].(obj) }
	m := snapshot()
	if len(m["todos"].([]any)) != 4 || len(m["periods"].([]any)) != 2 || len(m["history"].([]any)) != 1 {
		t.Fatal("duplicate/missing tasks or history")
	}
	if guest.call("GET", path, nil, 200)["items"].([]any)[0].(obj)["editable"] != false {
		t.Fatal("unexpected edit permission")
	}
	guest.call("POST", path, obj{"operation_id": "guest", "change": obj{"action": "finish", "id": id, "expected_revision": 1}}, 403)
	agent := &authClient{t: t, h: owner.h, token: owner.call("POST", "/api/v1/tokens", obj{"name": "synthetic", "scopes": []string{"todos:read"}}, 201)["credential"].(string)}
	agent.call("GET", path, nil, 403)
	const q = "/api/v1/calendar/schedule?from=2026-12-01&to=2027-01-01&timezone=UTC"
	if len(agent.call("GET", q, nil, 200)["items"].([]any)) != 4 || len(owner.call("GET", q+"&milestone="+id, nil, 200)["items"].([]any)) != 5 {
		t.Fatal("calendar visibility")
	}
	apply := func(c obj, want int) obj {
		c["id"] = id
		c["expected_revision"] = m["revision"]
		rev := obj{}
		for _, v := range m["todos"].([]any) {
			r := v.(obj)
			rev[r["id"].(string)] = r["revision"]
		}
		if c["original"] != nil {
			c["task_revisions"] = rev
		}
		in := obj{"operation_id": store.ID(), "change": c}
		out := owner.call("POST", path, in, want)
		if want == 200 {
			replay := owner.call("POST", path, in, want)
			if replay["revision"] != out["revision"] {
				t.Fatal("replay changed revision")
			}
			m = out
		}
		return out
	}
	apply(obj{"action": "move", "original": "2026-12-08", "date": "2026-12-15"}, 400)
	apply(obj{"action": "move", "original": "2026-12-08", "date": "2026-12-09", "future": true}, 200)
	if m["periods"].([]any)[1].(obj)["date"] != "2026-12-16" || m["todos"].([]any)[0].(obj)["schedule"].(obj)["start_date"] != "2026-12-08" {
		t.Fatal("step offset not preserved")
	}
	apply(obj{"action": "skip", "original": "2026-12-08"}, 200)
	if len(owner.call("GET", q+"&milestone="+id, nil, 200)["items"].([]any)) != 3 {
		t.Fatal("skipped tasks are still active")
	}
	apply(obj{"action": "restore", "original": "2026-12-08"}, 200)
	report := owner.call("POST", "/api/v1/reports", obj{"title": "Published", "body": "Two posts", "source_id": "synthetic-published", "project_id": project}, 200)
	options := owner.call("GET", path+"/options?project="+project, nil, 200)
	if len(options["reports"].([]any)) != 1 || len(options["todos"].([]any)) != 4 {
		t.Fatal("missing project evidence")
	}
	point := obj{"action": "checkin", "point": obj{"date": "2026-12-09", "value": 2, "report_id": report["id"]}}
	apply(point, 200)
	apply(point, 400)
	apply(obj{"action": "checkin", "points": []obj{{"date": "2026-12-10", "value": 1, "report_id": report["id"]}}}, 400)
	apply(obj{"action": "checkin", "point": obj{"date": "2026-12-16", "value": 1}}, 200)
	if m["current"] != float64(3) || len(m["reports"].([]any)) != 1 {
		t.Fatal("incorrect aggregate")
	}
	task := m["todos"].([]any)[3].(obj)
	owner.call("PATCH", "/api/v1/todos/"+task["id"].(string), obj{"title": "Manual change", "expected_revision": task["revision"], "operation_id": store.ID()}, 200)
	move := obj{"action": "move", "original": "2026-12-15", "date": "2026-12-18"}
	apply(move, 409)
	m = snapshot()
	apply(move, 400)
	if snapshot()["todos"].([]any)[2].(obj)["schedule"].(obj)["start_date"] != "2026-12-15" {
		t.Fatal("partial move after conflict")
	}
	apply(obj{"action": "finish"}, 200)
	if m["todos"].([]any)[0].(obj)["done"] == true {
		t.Fatal("closing milestone completed a task")
	}
}

func TestMilestoneReleaseAndGoal(t *testing.T) {
	type obj = map[string]any
	owner, _, _ := assistantFixture(t, "read_milestones", obj{})
	const path = "/api/v1/milestones"
	project := owner.call("POST", "/api/v1/catalog/project", obj{"name": "Software", "state": "active"}, 201)["id"].(string)
	task := owner.call("POST", "/api/v1/todos", obj{"title": "Deliver", "project_id": project, "column_id": "backlog", "operation_id": "deliver", "source_id": "test-deliver"}, 200)
	node := owner.call("POST", "/api/v1/calendar/events", obj{"title": "Launch", "project_id": project, "operation_id": "launch", "kind": "version", "source_id": "test-launch", "schedule": obj{"kind": "date-range", "start_date": "2026-12-20", "end_date": "2026-12-20"}}, 200)
	doc := knowledgeInput("Release notes")
	doc["project_id"] = project
	article := owner.call("POST", "/api/v1/context", doc, 200)
	doc = knowledgeInput("Not shared")
	doc["project_id"] = project
	doc["visibility"] = "personal"
	private := owner.call("POST", "/api/v1/context", doc, 200)
	spec := obj{"title": "Release", "kind": "release", "version": "v1.0.0", "project_id": project, "start": "2026-12-01", "end": "2026-12-31", "changelog": "Delivered", "context_ids": []any{private["id"]}, "event_ids": []any{node["id"]}, "todo_ids": []any{task["id"]}}
	apply := func(c obj, code int) obj {
		return owner.call("POST", path, obj{"operation_id": store.ID(), "change": c}, code)
	}
	create := obj{"action": "create", "spec": spec}
	apply(create, 400)
	spec["context_ids"] = []any{article["id"]}
	m := apply(create, 200)
	apply(create, 400)
	if len(m["events"].([]any)) != 1 || len(m["contexts"].([]any)) != 1 {
		t.Fatal("missing release evidence")
	}
	for kind, ref := range map[string]obj{"event": node, "todo": task} {
		links := owner.call("GET", path+"/links?kind="+kind+"&id="+ref["id"].(string)+"&project="+project, nil, 200)["items"].([]any)
		if len(links) != 1 || links[0].(obj)["id"] != m["id"] {
			t.Fatal("backlink missing")
		}
	}
	spec["version"] = "v1.1.0"
	edit := obj{"action": "edit", "id": m["id"], "expected_revision": 1, "spec": spec}
	apply(edit, 200)
	apply(edit, 409)
	rows := owner.call("GET", "/api/v1/calendar/schedule?from=2026-12-01&to=2027-01-01&timezone=UTC&milestone="+m["id"].(string), nil, 200)["items"].([]any)
	if len(rows) != 2 {
		t.Fatalf("expected release and node, got %d", len(rows))
	}
	for _, row := range rows {
		if row.(obj)["source"] == "event" && row.(obj)["milestones"].([]any)[0].(obj)["title"] != "v1.1.0 · Release" {
			t.Fatal("stale label")
		}
	}
	spec = obj{"title": "Usage", "project_id": project, "kind": "goal", "metric": "DAU", "baseline": 200, "target": 500, "start": "2026-12-01", "end": "2026-12-31"}
	m = apply(obj{"action": "create", "spec": spec}, 200)
	for _, day := range []int{16, 12} {
		m = apply(obj{"action": "checkin", "id": m["id"], "expected_revision": m["revision"], "point": obj{"date": time.Date(2026, 12, day, 0, 0, 0, 0, time.UTC).Format(time.DateOnly), "value": day * 20}}, 200)
	}
	if m["current"] != float64(320) {
		t.Fatal("older check-in overrode latest value")
	}
	spec["aggregate"] = "sum"
	apply(obj{"action": "edit", "id": m["id"], "expected_revision": m["revision"], "spec": spec}, 400)
}

func TestMilestoneAssistantBackfill(t *testing.T) {
	type obj = map[string]any
	args := obj{}
	owner, guest, _ := assistantFixture(t, "propose_milestone", args)
	const path = "/api/v1/milestones"
	project := owner.call("POST", "/api/v1/catalog/project", obj{"name": "Metrics", "state": "active"}, 201)["id"].(string)
	spec := obj{"kind": "goal", "project_id": project, "title": "Synthetic goal", "metric": "Devices", "target": 200, "aggregate": "latest", "start": "2026-04-01", "end": "2026-04-30"}
	id := owner.call("POST", path, obj{"operation_id": store.ID(), "change": obj{"action": "create", "spec": spec}}, 200)["id"].(string)
	read := func() obj { return owner.call("GET", path+"?id="+id, nil, 200)["items"].([]any)[0].(obj) }
	report := func(project, body string) string {
		return owner.call("POST", "/api/v1/reports", obj{"title": "Measurements", "body": body, "source_id": store.ID(), "project_id": project}, 200)["id"].(string)
	}
	r1 := report(project, "Apr 01–09, daily totals 0 through 8")
	r2 := report(project, "Apr 20, total 20")
	latest := obj{"date": "2026-04-20", "report_id": r2, "value": 20}
	owner.call("POST", path, obj{"operation_id": store.ID(), "change": obj{"action": "checkin", "id": id, "expected_revision": 1, "point": latest}}, 200)
	series := []obj{latest}
	for day := 9; day >= 1; day-- {
		series = append(series, obj{"date": time.Date(2026, 4, day, 0, 0, 0, 0, time.UTC).Format(time.DateOnly), "report_id": r1, "value": day - 1})
	}
	batch := func(points []obj) obj {
		return obj{"action": "checkin", "id": id, "expected_revision": 2, "points": points}
	}
	request := func(c obj) obj { return obj{"operation_id": store.ID(), "change": c} }
	other := owner.call("POST", "/api/v1/catalog/project", obj{"name": "Elsewhere", "state": "active"}, 201)["id"].(string)
	foreign := report(other, "Elsewhere")
	owner.call("POST", path, request(batch([]obj{series[1], {"date": "2026-04-02", "value": 1, "report_id": foreign}})), 404)
	for _, bad := range []obj{
		batch([]obj{}), batch([]obj{series[1], series[1]}), batch([]obj{series[1], latest}),
		batch([]obj{series[1], {"date": "2026-05-10", "report_id": r1, "value": 1}}),
		batch([]obj{{"date": "2026-04-02", "value": 1}}),
		batch([]obj{{"date": "2026-04-02", "report_id": r1}}),
		{"action": "checkin", "id": id, "expected_revision": 2, "point": latest, "points": series[1:]},
		{"action": "finish", "id": id, "expected_revision": 2, "points": series[1:]},
	} {
		owner.call("POST", path, request(bad), 400)
	}
	token := &authClient{t: t, h: owner.h, token: owner.call("POST", "/api/v1/tokens", obj{"name": "metrics-only", "scopes": []string{"milestones:read", "milestones:write"}}, 201)["credential"].(string)}
	token.call("POST", path, request(batch(series[1:])), 403)
	args["milestone"] = batch(series)
	cfg := configureAI(owner, "personal")
	res := owner.call("POST", "/api/v1/assistant/chat", obj{"request_id": store.ID(), "config_id": cfg, "message": "Backfill all measured dates", "approval_mode": "auto"}, 200)
	actions := res["turn"].(obj)["actions"].([]any)
	if len(actions) != 1 || actions[0].(obj)["state"] != "pending" || read()["revision"] != float64(2) {
		t.Fatalf("batch must wait for one confirmation: %v", actions)
	}
	card := actions[0].(obj)
	rows := card["payload"].(obj)["milestone"].(obj)["points"].([]any)
	if len(rows) != 9 || rows[0].(obj)["date"] != "2026-04-01" {
		t.Fatalf("incomplete or unsorted preview: %v", rows)
	}
	url := "/api/v1/assistant/actions/" + card["id"].(string)
	guest.call("POST", url, obj{"decision": "confirm"}, 404)
	for range 2 {
		if got := owner.call("POST", url, obj{"decision": "confirm"}, 200); got["state"] != "done" {
			t.Fatalf("confirmation failed: %v", got)
		}
	}
	m := read()
	pts := m["points"].([]any)
	if len(pts) != 10 || pts[0].(obj)["value"] != float64(0) || m["current"] != float64(20) || m["revision"] != float64(3) || len(m["history"].([]any)) != 3 || len(m["reports"].([]any)) != 2 {
		t.Fatalf("wrong projection: %v", m)
	}
	if links := owner.call("GET", path+"/links?project="+project+"&kind=report&id="+r1, nil, 200); len(links["items"].([]any)) != 1 {
		t.Fatal("missing or duplicate backlink")
	}
	restricted := token.call("GET", path+"?id="+id, nil, 200)["items"].([]any)[0].(obj)
	if restricted["points"].([]any)[0].(obj)["report_id"] != "" || restricted["history"].([]any)[2].(obj)["change"].(obj)["points"] != nil {
		t.Fatal("source reference leaked")
	}
	owner.call("POST", path, request(batch(series[1:])), 409)
	owner.call("POST", path, request(obj{"action": "checkin", "id": id, "expected_revision": 3, "point": series[1]}), 400)
	spec["start"] = "2026-04-02"
	owner.call("POST", path, request(obj{"action": "edit", "id": id, "expected_revision": 3, "spec": spec}), 400)
	args["milestone"].(obj)["expected_revision"] = 3
	if len(proposal(owner, cfg)["turn"].(obj)["actions"].([]any)) != 0 {
		t.Fatal("already recorded dates proposed again")
	}
}
