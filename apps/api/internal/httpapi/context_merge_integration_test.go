package httpapi

import (
	"testing"

	"coflow/api/internal/store"
)

func TestContextDuplicateMergeIsAtomicAndScoped(t *testing.T) {
	owner, guest, _ := assistantFixture(t, "read_workspace", nil)
	const list = "/api/v1/context-duplicates?team_only=true&kind=document"
	const merge = "/api/v1/context-merge"
	const docs = "/api/v1/context"
	first := owner.call("POST", "/api/v1/todos", map[string]any{"title": "Source 1", "column_id": "backlog", "source_id": store.ID(), "operation_id": store.ID()}, 200)
	second := owner.call("POST", "/api/v1/todos", map[string]any{"title": "Source 2", "column_id": "backlog", "source_id": store.ID(), "operation_id": store.ID()}, 200)
	create := func(title, body string, task any) map[string]any {
		in := knowledgeInput(title)
		in["kind"], in["body"] = "document", body
		in["sources"] = []any{map[string]any{"kind": "todo", "id": task, "quote": title}}
		return owner.call("POST", docs, in, 200)
	}
	a := create("First", "Shared\r\ntext", first["id"])
	b := create("Keep", "Shared\ntext", second["id"])
	c := create("Third", "Shared\ntext", first["id"])
	create("Similar", "Shared\ntext!", second["id"])
	groups := owner.call("GET", list, nil, 200)["groups"].([]any)
	if len(groups) != 1 || len(groups[0].(map[string]any)["items"].([]any)) != 3 || groups[0].(map[string]any)["source_count"] != float64(2) {
		t.Fatal("wrong duplicate group or source union", groups)
	}
	if len(guest.call("GET", list, nil, 200)["groups"].([]any)) != 0 {
		t.Fatal("non-writable documents offered for merge")
	}
	input := map[string]any{
		"operation_id": store.ID(), "target_id": b["id"], "expected_revision": b["revision"],
		"duplicates": []map[string]any{{"id": a["id"], "expected_revision": a["revision"]}, {"id": c["id"], "expected_revision": c["revision"]}},
	}
	guest.call("POST", merge, input, 403)
	agent := &authClient{t: t, h: owner.h, token: owner.call("POST", "/api/v1/tokens", map[string]any{"name": "Synthetic writer", "scopes": []string{"context:read", "context:write", "todos:read"}}, 201)["credential"].(string)}
	agent.call("GET", list, nil, 403)
	agent.call("POST", merge, input, 403)
	// A concurrent edit of the final copy must prevent every write.
	c = owner.call("PATCH", docs+"/"+c["id"].(string), knowledgePatch(c, "edit"), 200)
	owner.call("POST", merge, input, 409)
	for _, item := range []map[string]any{a, b} {
		got := owner.call("GET", docs+"/"+item["id"].(string), nil, 200)
		if got["revision"] != item["revision"] || got["state"] != item["state"] {
			t.Fatal("stale merge mutated another participant")
		}
	}
	input["duplicates"].([]map[string]any)[1]["expected_revision"] = c["revision"]
	for range 2 {
		got := owner.call("POST", merge, input, 200)
		if got["id"] != b["id"] || got["revision"] != float64(2) || got["title"] != "Keep" || got["body"] != b["body"] ||
			len(got["sources"].([]any)) != 2 || got["history"].([]any)[1].(map[string]any)["action"] != "merge-sources" {
			t.Fatal("merge or replay did not preserve canonical document and citations", got)
		}
	}
	for _, item := range []map[string]any{a, c} {
		got := owner.call("GET", docs+"/"+item["id"].(string), nil, 200)
		history := got["history"].([]any)
		if got["state"] != "archived" || got["superseded_by"] != b["id"] || got["revision"] != item["revision"].(float64)+1 ||
			history[len(history)-1].(map[string]any)["action"] != "merge" || history[0].(map[string]any)["body"] != item["body"] {
			t.Fatal("missing copy, replacement or original history", got)
		}
	}
	if len(owner.call("GET", list, nil, 200)["groups"].([]any)) != 0 {
		t.Fatal("archived copies still offered")
	}
	input["duplicates"] = input["duplicates"].([]map[string]any)[:1]
	owner.call("POST", merge, input, 409)
}
