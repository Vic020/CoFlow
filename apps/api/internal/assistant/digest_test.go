package assistant

import (
	"context"
	"errors"
	"strings"
	"testing"

	"coflow/api/internal/workspace"
)

func TestActivityDigestPlanning(t *testing.T) {
	items := []workspace.ActivityItem{{Kind: "gap"}, {Kind: "review"}, {Kind: "assistant"}, {Kind: "review"}, {Kind: "gap"}}
	batches := digestBatches("attention", items)
	if len(batches) != 4 || len(batches[0]) != 1 || len(batches[1]) != 1 || batches[0][0].Kind != "review" || batches[1][0].Kind != "review" || len(batches[3]) != 2 {
		t.Fatal("decisions must stay separate", batches)
	}
	batches = digestBatches("timeline", make([]workspace.ActivityItem, 49))
	if len(batches) != 3 || len(batches[2]) != 1 {
		t.Fatal("incorrect chunking")
	}
	if workspace.BriefingText("untrusted sk-12345678901234567890 text") != "[redacted]" {
		t.Fatal("sensitive data in model input")
	}
}

func TestActivityDigestStructuredOutput(t *testing.T) {
	items := make([]workspace.ActivityItem, 6)
	for i := range items {
		items[i].Excerpt = strings.Repeat("例", 1100)
	}
	if batches := splitDigest(items); len(batches) != 2 || len(batches[0]) != 4 || len(batches[1]) != 2 {
		t.Fatal("expected a split based on evidence size")
	}
	key := digestBatchKey(items)
	items[0].Excerpt = "changed"
	if digestBatchKey(items) == key {
		t.Fatal("changed evidence reused")
	}
	answer, err := parseDigestAnswer("```json\n"+`{"title":"Short","summary":"Ready","primary":"2"}`+"\n```", nil)
	if err != nil || answer.Primary != 2 {
		t.Fatal(answer, err)
	}
	for _, invalid := range []string{`{"title":"Only"}`, `{"title":"A","summary":" " }`, `{"title":"A","summary":"yes"}{}`} {
		if _, err := parseDigestAnswer(invalid, nil); err == nil {
			t.Fatal("accepted incomplete output")
		}
	}
	for err, want := range map[error]string{
		context.DeadlineExceeded: "timeout", errDigestFormat: "invalid_summary", errors.New("模型服务返回 HTTP 429，请检查配置"): "http_429", errors.New("private provider error"): "unknown", errors.New(taskBudgetMessage): "task_tokens",
	} {
		if got := digestFailure(err); got != want {
			t.Errorf("got %s, want %s", got, want)
		}
	}
}
