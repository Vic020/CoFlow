package httpapi

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"coflow/api/internal/store"
)

func TestContextAutoUpdateInheritsPrivateIndexClassification(t *testing.T) {
	args := map[string]any{}
	owner, guest, _ := assistantFixture(t, "propose_context", args)
	input := knowledgeInput("Synthetic private index")
	input["kind"], input["visibility"] = "index", "personal"
	index := owner.call("POST", "/api/v1/context", input, 200)
	id := index["id"].(string)
	args["context_id"], args["expected_revision"] = id, index["revision"]
	// The UTF-8 body fits exactly. The surrounding tool arguments exceed it.
	body := strings.Repeat("文", 6666) + "ok"
	args["knowledge"] = map[string]any{"title": index["title"], "body": body}

	result := owner.call("POST", "/api/v1/assistant/context-auto", map[string]any{
		"config_id": configureAI(owner, "personal"), "request_id": store.ID(),
		"mode": "organize", "source_kind": "context", "source_id": id,
	}, 200)
	if len(result["errors"].([]any)) != 0 || len(result["items"].([]any)) != 1 || result["items"].([]any)[0].(map[string]any)["id"] != id {
		t.Fatal("expected one successful in-place update", result)
	}
	saved := owner.call("GET", "/api/v1/context/"+id, nil, 200)
	if saved["body"] != body || saved["kind"] != "index" || saved["visibility"] != "personal" {
		t.Fatal("update lost the body or existing classification")
	}
	guest.call("GET", "/api/v1/context/"+id, nil, 404)
}

func TestContextAutoInvalidCallRecovery(t *testing.T) {
	count := 0
	var id string
	owner, config, _ := chatRuntimeFixture(t, func(r *http.Request) (*http.Response, error) {
		count++
		callID, content := "", "discarded text"
		if count == 2 {
			var prompt map[string]any
			if err := json.NewDecoder(r.Body).Decode(&prompt); err != nil {
				t.Fatal(err)
			}
			if raw, _ := json.Marshal(prompt); strings.Contains(string(raw), content) {
				t.Fatal("replayed malformed proposal")
			}
			callID, content = "corrected", "corrected text"
		}
		args, _ := json.Marshal(map[string]any{"context_id": id, "expected_revision": 1,
			"knowledge": map[string]any{"title": "Synthetic guide", "body": content, "kind": "document", "visibility": "team"}})
		call := map[string]any{"id": callID, "type": "function", "function": map[string]any{"name": "propose_context", "arguments": string(args)}}
		return modelReply(map[string]any{"role": "assistant", "tool_calls": []any{call}}), nil
	})
	id = owner.call("POST", "/api/v1/context", knowledgeInput("Synthetic guide"), 200)["id"].(string)
	run := func(status int) map[string]any {
		return owner.call("POST", "/api/v1/assistant/context-auto", map[string]any{
			"config_id": config, "request_id": store.ID(), "mode": "organize", "source_kind": "context", "source_id": id,
		}, status)
	}
	result := run(200)
	if count != 2 || len(result["items"].([]any)) != 1 || len(result["errors"].([]any)) != 0 {
		t.Fatal("expected one corrected call and one result", count, result)
	}
	saved := owner.call("GET", "/api/v1/context/"+id, nil, 200)
	if saved["body"] != "corrected text" {
		t.Fatal("discarded call was executed")
	}
	run(400)
	if count != 4 {
		t.Fatal("recovery must stop after one malformed retry", count)
	}
	owner.call("PATCH", "/api/v1/assistant/behavior", map[string]any{"model_retries": 0, "revision": 0}, 200)
	run(400)
	if count != 5 || owner.call("GET", "/api/v1/context/"+id, nil, 200)["revision"] != saved["revision"] {
		t.Fatal("disabled recovery generated a retry or changed the saved entry")
	}
}

func TestAssistantContextCreateCorrectsVisibilityBeforeApproval(t *testing.T) {
	call := func(id, visibility string) map[string]any {
		entry := map[string]any{"title": "Synthetic guide", "body": "Synthetic facts", "kind": "document"}
		if visibility != "" {
			entry["visibility"] = visibility
		}
		raw, _ := json.Marshal(map[string]any{"knowledge": entry})
		return map[string]any{"id": id, "type": "function", "function": map[string]any{"name": "propose_context", "arguments": string(raw)}}
	}
	round := 0
	owner, config, _ := chatRuntimeFixture(t, func(r *http.Request) (*http.Response, error) {
		round++
		switch round {
		case 1:
			return modelReply(map[string]any{"role": "assistant", "tool_calls": []any{call("missing", ""), call("invalid", "public")}}), nil
		case 2:
			var request struct {
				Messages []struct{ Role, Content string }
			}
			if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
				t.Fatal(err)
			}
			rejected := 0
			for _, msg := range request.Messages {
				if msg.Role != "tool" {
					continue
				}
				var receipt map[string]any
				if json.Unmarshal([]byte(msg.Content), &receipt) != nil || receipt["not_executed"] != true || receipt["error"] == nil || receipt["action_id"] != nil {
					t.Fatal("expected a correctable tool error without a draft", msg.Content)
				}
				rejected++
			}
			if rejected != 2 {
				t.Fatal("expected feedback for both visibility errors", rejected)
			}
			return modelReply(map[string]any{"role": "assistant", "tool_calls": []any{call("corrected", "personal")}}), nil
		default:
			return modelReply(map[string]any{"role": "assistant", "content": "Ready for review."}), nil
		}
	})
	turn := proposal(owner, config)["turn"].(map[string]any)
	actions := turn["actions"].([]any)
	if len(actions) != 1 {
		t.Fatal("expected only the corrected proposal", actions)
	}
	action := actions[0].(map[string]any)
	entry := action["payload"].(map[string]any)["knowledge"].(map[string]any)
	if action["state"] != "pending" || entry["visibility"] != "personal" {
		t.Fatal("wrong draft awaiting approval", action)
	}
	if owner.call("GET", "/api/v1/context", nil, 200)["total"].(float64) != 0 {
		t.Fatal("wrote Context before confirmation")
	}
}
