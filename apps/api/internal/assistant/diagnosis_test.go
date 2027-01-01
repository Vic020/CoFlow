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
	// Each bit varies one independent fact. Never infer missing visibility
	// from unrelated failures, client-supplied fields or a successful action.
	for mask := range 32 {
		a := Action{Kind: "propose_context", State: "failed", Payload: json.RawMessage(`{"knowledge":{"kind":"index"}}`)}
		code, detail := "invalid_input", "类型、可见范围或状态无效"
		if mask&1 != 0 {
			a.Kind = "propose_todo"
		}
		if mask&2 != 0 {
			a.State = "done"
		}
		if mask&4 != 0 {
			code = "conflict"
		}
		if mask&8 != 0 {
			detail += " private-detail"
		}
		if mask&16 != 0 {
			a.Payload = json.RawMessage(`{"knowledge":{"kind":"index","visibility":"team"}}`)
		}
		got := actionReceiptState(a, mustJSON(message{"error_code": code, "error": detail, "recorded_count": 0, "linked_count": 5, "error_field": "private-field"}))
		want := message{"action_id": a.ID, "kind": a.Kind, "title": a.Title, "state": a.State}
		if mask == 0 {
			want["error_field"], want["error_reason"] = "knowledge.visibility", "missing"
		}
		if a.State == "failed" {
			want["error_code"] = code
		} else {
			want["recorded_count"], want["linked_count"] = 0, 5
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("mask=%05b: got %#v, want %#v", mask, got, want)
		}
	}
}
