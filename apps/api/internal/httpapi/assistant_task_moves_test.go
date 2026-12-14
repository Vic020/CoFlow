package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"
	"testing"

	"coflow/api/internal/store"
	"coflow/api/internal/workspace"
)

func TestAssistantSiblingMoves(t *testing.T) {
	for _, scenario := range []string{"reverse", "human-task", "human-board", "other-turn", "legacy", "legacy-changed"} {
		t.Run(scenario, func(t *testing.T) {
			var calls []any
			owner, config, repo := chatRuntimeFixture(t, func(_ *http.Request) (*http.Response, error) {
				if len(calls) == 0 {
					return modelReply(map[string]any{"role": "assistant", "content": "Review changes."}), nil
				}
				answer := modelReply(map[string]any{"role": "assistant", "tool_calls": calls})
				calls = nil
				return answer, nil
			})
			create := func() map[string]any {
				return owner.call("POST", "/api/v1/todos", map[string]any{"title": "Batch QA", "column_id": "backlog", "source_id": store.ID(), "operation_id": store.ID()}, 200)
			}
			boardRevision := func() any { return owner.call("GET", "/api/v1/todo-board", nil, 200)["revision"] }
			first, second, third := create(), create(), create()
			third = owner.call("PATCH", "/api/v1/todos/"+third["id"].(string), map[string]any{"action": "complete", "operation_id": store.ID(), "board_revision": boardRevision(), "expected_revision": third["revision"]}, 200)
			revision := boardRevision()
			draft := func(task map[string]any, change string) {
				args, _ := json.Marshal(map[string]any{"todo_id": task["id"], "change_action": change, "expected_revision": task["revision"], "board_revision": revision, "column_id": "doing"})
				calls = append(calls, map[string]any{"id": fmt.Sprintf("move-%d", len(calls)), "type": "function", "function": map[string]any{"name": "propose_task_change", "arguments": string(args)}})
			}
			var conversation string
			var paths []string
			send := func() {
				in := map[string]any{"request_id": store.ID(), "conversation_id": conversation, "config_id": config, "message": "Prepare changes."}
				res := owner.call("POST", "/api/v1/assistant/chat", in, 200)
				conversation = res["conversation_id"].(string)
				for _, action := range res["turn"].(map[string]any)["actions"].([]any) {
					paths = append(paths, action.(map[string]any)["id"].(string))
				}
			}
			draft(first, "complete")
			if scenario == "other-turn" {
				send()
			}
			draft(second, "complete")
			draft(third, "reopen")
			send()
			if len(paths) != 3 {
				t.Fatal("missing task proposals", len(paths))
			}
			decide := func(i int, decision, want string) {
				t.Helper()
				v := owner.call("POST", "/api/v1/assistant/actions/"+paths[i], map[string]any{"decision": decision}, 200)
				if v["state"] != want {
					t.Fatalf("card %d %s: got %v", i, decision, v)
				}
			}
			readSecond := func() map[string]any { return owner.call("GET", "/api/v1/todos/"+second["id"].(string), nil, 200) }
			edit := func() {
				owner.call("PATCH", "/api/v1/todos/"+second["id"].(string), map[string]any{"action": "edit", "operation_id": store.ID(), "expected_revision": second["revision"], "title": "New scope"}, 200)
			}
			if scenario == "reverse" {
				decide(2, "confirm", "done")
				decide(1, "confirm", "done")
				decide(0, "confirm", "done")
				decide(1, "confirm", "done")
				if boardRevision() != revision.(float64)+3 || readSecond()["completed_at"] == nil {
					t.Fatal("wrong board revision or task state")
				}
				return
			}
			decide(0, "confirm", "done")
			switch scenario {
			case "human-task":
				edit()
			case "human-board":
				create() // An extra revision with no sibling receipt must block execution.
			case "legacy", "legacy-changed":
				if _, e := repo.Pool().Exec(t.Context(), `UPDATE assistant_actions SET state='failed',decided_at=now(),result=jsonb_build_object('error',$2::text) WHERE id=$1`, paths[1], workspace.TodoConflictMessage); e != nil {
					t.Fatal(e)
				}
				retryable := func() bool {
					c := owner.call("GET", "/api/v1/assistant/conversations/"+conversation, nil, 200)
					return c["turns"].([]any)[0].(map[string]any)["actions"].([]any)[1].(map[string]any)["retryable"] == true
				}
				if !retryable() {
					t.Fatal("expected manual recovery for legacy conflict")
				}
				decide(1, "confirm", "failed")
				if readSecond()["completed_at"] != nil {
					t.Fatal("read or duplicate confirmation retried a failed operation")
				}
				if scenario == "legacy" {
					decide(1, "retry", "done")
					decide(1, "retry", "done")
					if boardRevision() != revision.(float64)+2 || readSecond()["completed_at"] == nil {
						t.Fatal("recovery must write exactly once")
					}
					return
				}
				edit()
				if retryable() {
					t.Fatal("recovery shown after target changed")
				}
				decide(1, "retry", "failed")
			}
			decide(1, "confirm", "failed")
			if readSecond()["completed_at"] != nil {
				t.Fatal("unrelated write or turn bypassed revision check")
			}
		})
	}
}
