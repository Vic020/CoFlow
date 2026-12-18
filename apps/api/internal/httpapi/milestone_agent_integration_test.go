package httpapi

import (
	"encoding/json"
	"strings"
	"testing"

	"coflow/api/internal/store"
)

func TestMilestoneAgentAccessAndPreview(t *testing.T) {
	type obj = map[string]any
	owner, guest, _ := assistantFixture(t, "read_milestones", obj{})
	const path = "/api/v1/milestones"
	const read = "milestones:read"
	const write = "milestones:write"
	token := func(who *authClient, scopes ...string) *authClient {
		return &authClient{t: t, h: who.h, token: who.call("POST", "/api/v1/tokens", obj{"name": "synthetic", "scopes": scopes}, 201)["credential"].(string)}
	}
	owner.call("POST", "/api/v1/tokens", obj{"name": "write only", "scopes": []string{"todos:read", write}}, 400)
	reader := token(owner, read)
	writer := token(owner, read, write)
	agent := token(owner, read, write, "todos:read", "todos:write", "context:read", "calendar:read", "reports:read")
	other := token(guest, read, write)
	old := token(owner, "todos:read", "todos:write", "context:read", "calendar:read", "reports:read")
	if raw, _ := json.Marshal(reader.call("GET", "/api/v1/meta", nil, 200)["agent_capabilities"]); !strings.Contains(string(raw), "milestones-v1") {
		t.Fatal("capability missing")
	}
	project := owner.call("POST", "/api/v1/catalog/project", obj{"name": "Newsletter", "state": "active"}, 201)["id"].(string)
	k := knowledgeInput("Team reference")
	k["project_id"] = project
	doc := owner.call("POST", "/api/v1/context", k, 200)["id"].(string)
	report := owner.call("POST", "/api/v1/reports", obj{"source_id": "synthetic-report", "title": "Actual results", "project_id": project, "body": "Measured"}, 200)["id"].(string)
	event := owner.call("POST", "/api/v1/calendar/events", obj{"title": "Calendar marker", "kind": "version", "project_id": project, "operation_id": store.ID(), "source_id": "synthetic-marker", "schedule": obj{"kind": "date-range", "start_date": "2026-12-01", "end_date": "2026-12-01"}}, 200)["id"].(string)
	spec := obj{"kind": "campaign", "title": "Campaign", "metric": "Subscribers", "baseline": 10, "target": 100, "aggregate": "sum", "project_id": project, "start": "2026-12-01", "end": "2026-12-31", "context_ids": []string{doc}, "event_ids": []string{event}}
	plan := obj{"dates": []string{"2026-12-02", "2026-12-09"}, "steps": []obj{{"title": "Private task title", "offset": 0}}}
	request := obj{"operation_id": "planned", "change": obj{"action": "create", "spec": spec, "plan": plan}, "preview": true}
	old.call("GET", path, nil, 403)
	old.call("POST", path, request, 403)
	reader.call("POST", path, request, 403)
	writer.call("POST", path, request, 403)
	token(owner, read, write, "todos:read", "context:read", "calendar:read").call("POST", path, request, 403)
	pre := agent.call("POST", path, request, 200)
	if pre["preview"] != true || len(pre["milestone"].(obj)["todos"].([]any)) != 2 ||
		len(owner.call("GET", path, nil, 200)["items"].([]any)) != 0 || len(owner.call("GET", "/api/v1/todos", nil, 200)["items"].([]any)) != 0 {
		t.Fatal("preview leaked")
	}
	request["preview"] = false
	m := agent.call("POST", path, request, 200)
	id := m["id"].(string)
	task := m["todos"].([]any)[0].(obj)["id"].(string)
	if agent.call("POST", path, request, 200)["id"] != id || len(owner.call("GET", "/api/v1/todos", nil, 200)["items"].([]any)) != 2 {
		t.Fatal("duplicate delivery")
	}
	change := func(client *authClient, c obj, rev, code int) obj {
		c["id"] = id
		c["expected_revision"] = rev
		return client.call("POST", path, obj{"operation_id": store.ID(), "change": c}, code)
	}
	change(other, obj{"action": "archive"}, 1, 403)
	change(writer, obj{"action": "move", "original": "2026-12-02", "date": "2026-12-03"}, 1, 403)
	point := obj{"action": "checkin", "point": obj{"todo_id": task, "report_id": report, "date": "2026-12-02", "value": 3}}
	change(writer, point, 1, 403)
	change(agent, point, 1, 200)
	change(agent, point, 2, 400)
	readURL := path + "?id=" + id
	opts := path + "/options?project=" + project
	links := path + "/links?project=" + project + "&kind=context&id=" + doc
	reader.call("GET", links, nil, 403)
	if len(agent.call("GET", links, nil, 200)["items"].([]any)) != 1 {
		t.Fatal("context link missing")
	}
	checkHidden := func(v obj) {
		t.Helper()
		data, _ := json.Marshal(v)
		for _, secret := range []string{task, report, event, doc, "Private task title", "Actual results", "Team reference", "Calendar marker"} {
			if strings.Contains(string(data), secret) {
				t.Fatal("source leaked through scope projection")
			}
		}
	}
	checkHidden(reader.call("GET", opts, nil, 200))
	v := reader.call("GET", readURL, nil, 200)["items"].([]any)[0].(obj)
	if len(v["omitted_scopes"].([]any)) != 4 || v["current"] != float64(13) || v["editable"] != false || len(v["history"].([]any)) != 2 {
		t.Fatal("missing read-only progress")
	}
	checkHidden(v)
	delete(spec, "event_ids")
	delete(spec, "context_ids")
	spec["title"] = "Revised campaign"
	checkHidden(change(writer, obj{"action": "edit", "spec": spec}, 2, 200))
	v = agent.call("GET", readURL, nil, 200)["items"].([]any)[0].(obj)
	if len(v["contexts"].([]any)) != 1 || len(v["events"].([]any)) != 1 || len(v["points"].([]any)) != 1 {
		t.Fatal("scoped edit cleared invisible evidence")
	}
	source := obj{"kind": "context", "id": doc}
	change(writer, obj{"action": "unbind", "binding": source}, 3, 403)
	change(agent, obj{"action": "unbind", "binding": source}, 3, 200)
	change(agent, obj{"action": "bind", "binding": source}, 3, 409)
	change(agent, obj{"action": "bind", "binding": source}, 4, 200)
	q := "/api/v1/calendar/schedule?from=2026-12-01&to=2027-01-01&timezone=UTC&milestone=" + id
	old.call("GET", q, nil, 403)
	if len(reader.call("GET", q, nil, 200)["items"].([]any)) != 1 || len(agent.call("GET", q, nil, 200)["items"].([]any)) != 4 {
		t.Fatal("incorrect scoped Gantt results")
	}
	checkHidden(change(writer, obj{"action": "finish"}, 5, 200))
	if len(reader.call("GET", path+"?status=done", nil, 200)["items"].([]any)) != 1 {
		t.Fatal("missing completed milestone")
	}
	change(writer, obj{"action": "archive"}, 6, 200)
	change(writer, obj{"action": "reopen"}, 7, 200)
}
