package httpapi

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"

	"coflow/api/internal/identity"
	"coflow/api/internal/store"
)

// The model reads a multi-day source, proposes only the first measurement,
// then prints a complete table. The reply itself must never become a write.
func TestMilestoneConversationReconciliation(t *testing.T) {
	type obj = map[string]any
	owner, _, repo := assistantFixture(t, "read_milestones", obj{})
	cfg := configureAI(owner, "personal")
	const path = "/api/v1/milestones"
	project := owner.call("POST", "/api/v1/catalog/project", obj{"name": "Coverage", "state": "active"}, 201)["id"].(string)
	spec := obj{"kind": "goal", "project_id": project, "title": "Coverage", "metric": "Tests", "target": 100, "start": "2026-04-01", "end": "2026-04-30"}
	id := owner.call("POST", path, obj{"operation_id": store.ID(), "change": obj{"action": "create", "spec": spec}}, 200)["id"].(string)
	report := owner.call("POST", "/api/v1/reports", obj{"title": "Daily totals", "body": "April 1: 13, April 2: 22, April 3: 36", "source_id": store.ID(), "project_id": project}, 200)["id"].(string)
	point := func(day string, value int) obj { return obj{"date": day, "value": value, "report_id": report} }
	a, b, c := point("2026-04-01", 13), point("2026-04-02", 22), point("2026-04-03", 36)
	call := func(name string, args obj, seq string) obj {
		raw, _ := json.Marshal(args)
		return obj{"id": "call-" + seq, "type": "function", "function": obj{"name": name, "arguments": string(raw)}}
	}
	propose := func(fields obj, seq string) obj {
		fields["id"] = id
		fields["expected_revision"] = 1
		fields["action"] = "checkin"
		return call("propose_milestone", obj{"milestone": fields}, seq)
	}
	const table = "| # | Date | Total |\n|---|---|---|\n|1|4/1|13|\n|2|04/02|22|\n|3|2026-04-03|36|\n|4|4/4|—|"
	var thread string
	simulate := func(initial, fix []obj) obj {
		round := 0
		client := &http.Client{Transport: modelTransport(func(r *http.Request) (*http.Response, error) {
			round++
			msg := obj{"role": "assistant"}
			switch round {
			case 1:
				msg["tool_calls"] = []obj{call("find_reports", obj{"project_id": project}, "read")}
			case 2:
				msg["tool_calls"] = initial
			case 3:
				msg["content"] = table
			case 4:
				if fix == nil {
					t.Fatal("unexpected reconciliation")
				}
				msg["tool_calls"] = fix
			default:
				t.Fatal("unbounded reconciliation")
			}
			raw, _ := json.Marshal(obj{"choices": []obj{{"message": msg}}})
			return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(raw))}, nil
		})}
		owner.h = NewWithConfig(repo, Config{Identity: identity.New(repo.Pool()), AIEncryptionKey: base64.StdEncoding.EncodeToString(make([]byte, 32)), AIClient: client})
		out := owner.call("POST", "/api/v1/assistant/chat", obj{"request_id": store.ID(), "config_id": cfg, "message": "Record all reported daily results for this goal", "approval_mode": "auto"}, 200)
		thread = out["conversation_id"].(string)
		actions := out["turn"].(obj)["actions"].([]any)
		if len(actions) != 1 || actions[0].(obj)["state"] != "pending" {
			t.Fatalf("expected a single reviewable draft: %v", actions)
		}
		return actions[0].(obj)
	}
	first := propose(obj{"point": a}, "one")
	rejected := simulate([]obj{first}, []obj{call("propose_todo", obj{"title": "unrelated"}, "wrong")})
	if v := rejected["payload"].(obj)["uncovered_dates"].([]any); len(v) != 2 || v[0] != "2026-04-02" || v[1] != "2026-04-03" {
		t.Fatal(v)
	}
	wrongValue := simulate([]obj{first}, []obj{propose(obj{"points": []obj{b, point("2026-04-03", 37)}}, "wrong-value")})
	if wrongValue["payload"].(obj)["uncovered_dates"] == nil {
		t.Fatal("a corrected proposal with a conflicting value passed review")
	}
	split := simulate([]obj{first, propose(obj{"point": b}, "two"), propose(obj{"point": c}, "three")}, nil)
	fixed := simulate([]obj{first}, []obj{propose(obj{"points": []obj{b, c}}, "complete")})
	for _, card := range []obj{split, fixed} {
		payload := card["payload"].(obj)
		if payload["uncovered_dates"] != nil || len(payload["milestone"].(obj)["points"].([]any)) != 3 {
			t.Fatalf("partial proposal: %v", payload)
		}
	}
	read := func() obj { return owner.call("GET", path+"?id="+id, nil, 200)["items"].([]any)[0].(obj) }
	if len(read()["points"].([]any)) != 0 {
		t.Fatal("wrote during reconciliation")
	}
	confirm := func(card obj) obj {
		return owner.call("POST", "/api/v1/assistant/actions/"+card["id"].(string), obj{"decision": "confirm"}, 200)
	}
	done := confirm(fixed)
	if done["state"] != "done" || done["result"].(obj)["recorded_count"] != float64(3) {
		t.Fatal(done)
	}
	if stale := confirm(split); stale["state"] != "failed" || stale["result"].(obj)["error_code"] != "conflict" {
		t.Fatal("stale card was executed")
	}
	// The initial draft covered one observation. The live receipt now
	// covers three. A diagnosis must not re-run either tool, even on auto.
	attempts := 0
	client := &http.Client{Transport: modelTransport(func(r *http.Request) (*http.Response, error) {
		attempts++
		var request obj
		if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
			t.Fatal(err)
		}
		messages := request["messages"].([]any)
		evidence := messages[1].(obj)["content"].(string)
		if request["tools"] != nil || len(messages) != 3 || !strings.Contains(evidence, table[:13]) || !strings.Contains(evidence, `"recorded_count":3`) || !strings.Contains(evidence, `"prepared_count":3`) || !strings.Contains(evidence, `"phase":"review"`) || !strings.Contains(evidence, `"items":1`) || strings.Contains(evidence, "April 1: 13") || strings.Contains(evidence, "unrelated follow-up") {
			t.Fatal("expected only the selected turn, metadata and current receipt")
		}
		msg := obj{"role": "assistant", "content": "Three observations confirmed."}
		if attempts > 1 {
			msg = obj{"role": "assistant", "tool_calls": []obj{first}}
		}
		raw, _ := json.Marshal(obj{"choices": []obj{{"message": msg}}})
		return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(raw))}, nil
	})}
	owner.h = NewWithConfig(repo, Config{Identity: identity.New(repo.Pool()), AIEncryptionKey: base64.StdEncoding.EncodeToString(make([]byte, 32)), AIClient: client})
	input := obj{"request_id": store.ID(), "conversation_id": thread, "config_id": cfg, "message": "unrelated follow-up", "diagnose_turn": 1, "approval_mode": "auto"}
	const chat = "/api/v1/assistant/chat"
	diagnosis := owner.call("POST", chat, input, 200)["turn"].(obj)
	if diagnosis["diagnose_turn"] != float64(1) || len(diagnosis["actions"].([]any)) != 0 || diagnosis["approval_eligible"] == true {
		t.Fatal("diagnosis produced a change")
	}
	owner.call("POST", chat, input, 200)
	input["diagnose_turn"] = 2
	owner.call("POST", chat, input, 409)
	input["request_id"] = store.ID()
	input["diagnose_turn"] = 3
	owner.call("POST", chat, input, 400)
	input["diagnose_turn"] = 1
	input["web_enabled"] = true
	owner.call("POST", chat, input, 400)
	input["web_enabled"] = false
	owner.call("POST", chat, input, 400)
	if attempts != 2 {
		t.Fatal("unexpected model requests", attempts)
	}
	m := read()
	if len(m["points"].([]any)) != 3 || m["current"] != float64(36) || m["revision"] != float64(2) {
		t.Fatal(m)
	}
}
