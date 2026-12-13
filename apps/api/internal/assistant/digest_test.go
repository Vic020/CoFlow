package assistant

import (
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
