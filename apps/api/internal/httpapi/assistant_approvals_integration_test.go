package httpapi

import (
	"testing"

	"coflow/api/internal/store"
)

func TestAssistantReadOnlyReturnsEmptyActions(t *testing.T) {
	owner, _, _ := assistantFixture(t, "read_workspace", nil)
	config := configureAI(owner, "personal")
	input := map[string]any{"request_id": store.ID(), "config_id": config, "message": "Read workspace"}
	for i := 0; i < 2; i++ {
		out := owner.call("POST", "/api/v1/assistant/chat", input, 200)
		actions, ok := out["turn"].(map[string]any)["actions"].([]any)
		if !ok || len(actions) != 0 {
			t.Fatal("read-only response must return an empty actions array", out)
		}
		input["conversation_id"] = out["conversation_id"]
	}
}

func TestAssistantRememberedApprovals(t *testing.T) {
	owner, guest, _ := assistantFixture(t, "propose_todo", map[string]any{
		"title": "Synthetic task", "column_id": "backlog", "project_id": "general",
	})
	config := configureAI(owner, "personal")
	chat := func(conversation string) (string, map[string]any) {
		t.Helper()
		out := owner.call("POST", "/api/v1/assistant/chat", map[string]any{
			"request_id": store.ID(), "config_id": config, "message": "Prepare a synthetic task", "conversation_id": conversation,
		}, 200)
		return out["conversation_id"].(string), out["turn"].(map[string]any)["actions"].([]any)[0].(map[string]any)
	}
	decide := func(client *authClient, a map[string]any, decision string, status int) map[string]any {
		t.Helper()
		return client.call("POST", "/api/v1/assistant/actions/"+a["id"].(string), map[string]any{"decision": decision}, status)
	}
	first, action := chat("")
	if action["state"] != "pending" {
		t.Fatal("first action must require approval")
	}
	_, older := chat(first)
	decide(guest, action, "allow-session", 404)
	if v := decide(owner, action, "allow-session", 200); v["state"] != "done" {
		t.Fatal("initial action did not execute")
	}
	_, auto := chat(first)
	if auto["state"] != "done" || auto["result"].(map[string]any)["approval_mode"] != "saved" {
		t.Fatal("next eligible action in the same conversation did not execute", auto)
	}
	row := owner.call("GET", "/api/v1/assistant/conversations/"+first, nil, 200)
	for _, round := range row["turns"].([]any) {
		v := round.(map[string]any)["actions"].([]any)[0].(map[string]any)
		if v["id"] == older["id"] && v["state"] != "pending" {
			t.Fatal("an older draft was auto-approved")
		}
	}
	_, other := chat("")
	if other["state"] != "pending" {
		t.Fatal("session approval escaped the conversation")
	}
	decide(owner, other, "always-allow", 200)
	_, always := chat("")
	if always["state"] != "done" {
		t.Fatal("workspace approval was not applied")
	}
	if rows := guest.call("GET", "/api/v1/assistant/approvals", nil, 200)["items"].([]any); len(rows) != 0 {
		t.Fatal("another member can see the approvals")
	}
	for _, raw := range owner.call("GET", "/api/v1/assistant/approvals", nil, 200)["items"].([]any) {
		owner.call("DELETE", "/api/v1/assistant/approvals", raw, 200)
	}
	_, pending := chat(first)
	if pending["state"] != "pending" {
		t.Fatal("revoked approval executed a draft")
	}
}

func TestAssistantApprovalModes(t *testing.T) {
	type obj = map[string]any
	owner, _, _ := assistantFixture(t, "propose_todo", obj{"title": "Synthetic task", "column_id": "backlog", "project_id": "general"})
	config := configureAI(owner, "personal")
	const path = "/api/v1/assistant/chat"
	input := obj{"request_id": store.ID(), "config_id": config, "message": "Add a task", "approval_mode": "invalid"}
	owner.call("POST", path, input, 400)
	input["approval_mode"] = "auto"
	chat := func() obj {
		t.Helper()
		out := owner.call("POST", path, input, 200)
		input["conversation_id"] = out["conversation_id"]
		return out["turn"].(obj)["actions"].([]any)[0].(obj)
	}
	a := chat()
	if a["state"] != "done" || a["result"].(obj)["approval_mode"] != "auto" {
		t.Fatal("auto mode did not execute", a)
	}
	if chat()["id"] != a["id"] || len(owner.call("GET", "/api/v1/todos", nil, 200)["items"].([]any)) != 1 {
		t.Fatal("replay duplicated work")
	}
	if len(owner.call("GET", "/api/v1/assistant/approvals", nil, 200)["items"].([]any)) != 0 {
		t.Fatal("auto mode created a grant")
	}
	input["approval_mode"] = "ask"
	owner.call("POST", path, input, 409)
	input["request_id"] = store.ID()
	pending := chat()
	if pending["state"] != "pending" {
		t.Fatal("auto mode escaped its turn")
	}
	action := "/api/v1/assistant/actions/" + pending["id"].(string)
	owner.call("POST", action, obj{"decision": "auto-turn"}, 400)
	owner.call("POST", action, obj{"decision": "always-allow"}, 200)
	input["approval_mode"] = "manual"
	input["request_id"] = store.ID()
	if chat()["state"] != "pending" {
		t.Fatal("manual mode used a saved approval")
	}
	input["request_id"] = store.ID()
	input["approval_mode"] = "ask"
	if chat()["state"] != "done" {
		t.Fatal("on-demand mode lost a saved approval")
	}
}

func TestAssistantRunApprovalScope(t *testing.T) {
	type obj = map[string]any
	args := obj{}
	owner, _, repo := assistantFixture(t, "propose_milestone", args)
	config := configureAI(owner, "personal")
	project := owner.call("POST", "/api/v1/catalog/project", obj{"name": "Test project", "state": "active"}, 201)["id"]
	spec := obj{"kind": "goal", "title": "Synthetic", "project_id": project, "metric": "DAU", "target": 100, "start": "2026-12-01", "end": "2026-12-31"}
	args["milestone"] = obj{"action": "create", "spec": spec}
	svc := taskService(repo, fakeModel("propose_milestone", args).Transport.(modelTransport))
	id := store.ID()
	input := obj{"request_id": id, "config_id": config, "message": "Create a milestone", "approval_mode": "auto"}
	const path = "/api/v1/assistant/runs"
	run := owner.call("POST", path, obj{"id": id, "chat": input}, 202)
	input["approval_mode"] = "manual"
	owner.call("POST", path, obj{"id": id, "chat": input}, 409)
	if !svc.RunNextTask(t.Context()) {
		t.Fatal("worker did not claim task")
	}
	c := owner.call("GET", "/api/v1/assistant/conversations/"+run["conversation_id"].(string), nil, 200)
	turn := c["turns"].([]any)[0].(obj)
	if turn["approval_mode"] != "auto" || turn["actions"].([]any)[0].(obj)["state"] != "done" {
		t.Fatal("worker lost the selected approval policy", turn)
	}
	if len(owner.call("GET", "/api/v1/milestones", nil, 200)["items"].([]any)) != 1 {
		t.Fatal("missing milestone")
	}
}

func TestAssistantAutoModeStillPreviewsReports(t *testing.T) {
	type obj = map[string]any
	owner, _, _ := assistantFixture(t, "propose_report", obj{"title": "Synthetic update", "body": "Draft only."})
	in := obj{"request_id": store.ID(), "config_id": configureAI(owner, "personal"), "message": "Prepare a report", "approval_mode": "auto"}
	out := owner.call("POST", "/api/v1/assistant/chat", in, 200)
	if out["turn"].(obj)["actions"].([]any)[0].(obj)["state"] != "pending" {
		t.Fatal("report was published")
	}
}
