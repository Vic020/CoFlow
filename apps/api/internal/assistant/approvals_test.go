package assistant

import (
	"coflow/api/internal/workspace"
	"testing"
)

func TestAutoTurnAllowed(t *testing.T) {
	for _, test := range []struct {
		name, kind string
		args       ToolArgs
		want       bool
	}{
		{"single task", "propose_todo", ToolArgs{}, true},
		{"recurring task", "propose_todo", ToolArgs{Repeat: &workspace.RepeatRule{}}, false},
		{"schedule", "propose_schedule", ToolArgs{TodoID: "task", Schedule: &workspace.Schedule{}}, true},
		{"series", "propose_schedule", ToolArgs{TodoID: "task", Schedule: &workspace.Schedule{}, Repeat: &workspace.RepeatRule{}}, false},
		{"new draft", "propose_context", ToolArgs{Knowledge: &workspace.ContextEntry{}}, true},
		{"existing knowledge", "propose_context", ToolArgs{Knowledge: &workspace.ContextEntry{}, ContextID: "doc"}, false},
		{"record progress", "propose_milestone", ToolArgs{Milestone: &workspace.MilestoneChange{Action: "checkin"}}, true},
		{"batch", "propose_milestone", ToolArgs{Milestone: &workspace.MilestoneChange{Action: "create", Plan: &workspace.MilestonePlan{}}}, false},
		{"finish", "propose_milestone", ToolArgs{Milestone: &workspace.MilestoneChange{Action: "finish"}}, false},
		{"task status", "propose_task_change", ToolArgs{ChangeAction: "complete"}, false},
		{"unknown", "propose_unknown", ToolArgs{}, false},
	} {
		if autoTurnAllowed(test.kind, test.args) != test.want {
			t.Error(test.name)
		}
	}
}
