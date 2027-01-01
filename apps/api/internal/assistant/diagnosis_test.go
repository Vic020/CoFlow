package assistant

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"
)

func TestLegacyContextFailureDiagnosis(t *testing.T) {
	result := json.RawMessage(`{"error_code":"invalid_input","error":"类型、可见范围或状态无效","error_field":"private-field","error_reason":"private-reason"}`)
	for _, tc := range []struct{ name, knowledge, field, reason string }{
		{"omitted visibility", `{"kind":"index","body":"private-body"}`, "knowledge.visibility", "missing"},
		{"empty visibility", `{"kind":"document","visibility":""}`, "knowledge.visibility", "missing"},
		{"invalid visibility", `{"kind":"risk","visibility":"private-value"}`, "knowledge.visibility", "invalid"},
		{"missing kind", `{"visibility":"team"}`, "knowledge.kind", "missing"},
		{"invalid kind", `{"kind":"private-kind","visibility":"personal"}`, "knowledge.kind", "invalid"},
		{"state overridden", `{"kind":"rule","visibility":"team","state":"invalid"}`, "", ""},
		{"no draft", `null`, "", ""},
		{"unreadable draft", `{"kind":123}`, "", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			a := Action{ID: "test", Kind: "propose_context", Title: "Example", State: "failed",
				Payload: json.RawMessage(`{"project_id":"private-project","knowledge":` + tc.knowledge + `}`)}
			got := actionReceiptState(a, result)
			want := message{"action_id": a.ID, "kind": a.Kind, "title": a.Title, "state": a.State, "error_code": "invalid_input"}
			if tc.field != "" {
				want["error_field"], want["error_reason"] = tc.field, tc.reason
			}
			if !reflect.DeepEqual(got, want) {
				t.Fatalf("receipt = %#v, want %#v", got, want)
			}
			messages := diagnosisMessages("en", &Turn{Actions: []Action{a}}, []message{got})
			content := messages[1]["content"].(string)
			if strings.Contains(content, "private-") || !strings.Contains(content, string(mustJSON(want))) {
				t.Fatalf("unexpected diagnosis evidence: %s", content)
			}
		})
	}
}

func TestContextDiagnosisRequiresMatchingFailure(t *testing.T) {
	const failure = "类型、可见范围或状态无效"
	for _, tc := range []struct{ kind, state, code, detail string }{
		{"propose_context", "done", "invalid_input", failure},
		{"propose_context", "failed", "conflict", failure},
		{"propose_context", "failed", "invalid_input", failure + " private-detail"},
		{"propose_todo", "failed", "invalid_input", failure},
	} {
		a := Action{Kind: tc.kind, State: tc.state, Payload: json.RawMessage(`{"knowledge":{"kind":"index"}}`)}
		got := actionReceiptState(a, mustJSON(message{"error_code": tc.code, "error": tc.detail}))
		if got["error_field"] != nil || got["error_reason"] != nil || got["error"] != nil {
			t.Errorf("unexpected diagnosis for %+v: %#v", tc, got)
		}
	}
}
