package assistant

import (
	"encoding/json"
	"testing"

	"coflow/api/internal/identity"
	"coflow/api/internal/workspace"
)

func syntheticAssistantTask(t *testing.T, s *Service, p identity.Principal, label string) workspace.Todo {
	t.Helper()
	task, err := s.Workspace.ChangeTodo(t.Context(), p, "", workspace.TodoInput{
		OperationID: "create-" + label,
		Todo:        workspace.Todo{SourceID: label, Title: label, ColumnID: "backlog", DueDate: "2028-12-31", Agent: "Planner", Model: "Model"},
	})
	if err != nil {
		t.Fatal(err)
	}
	return task
}

// Civil dates, leap day, DST and year boundaries across provider-echoed
// timezones. Confirmation and replay must change only the schedule once.
func TestPropertyAssistantAllDaySchedule(t *testing.T) {
	p := identity.Principal{Kind: "session", TeamID: "team", UserID: "owner"}
	for _, dates := range [][2]string{{"2028-02-29", "2028-02-29"}, {"2026-03-07", "2026-03-09"}, {"2026-12-31", "2027-01-03"}} {
		for _, zone := range []string{"", "UTC", "Asia/Shanghai", "America/New_York", "Pacific/Kiritimati"} {
			s := &Service{Workspace: &workspace.Service{TodoDemo: &workspace.TodoMemory{}}}
			task := syntheticAssistantTask(t, s, p, "schedule")
			want := workspace.Schedule{Kind: "date-range", StartDate: dates[0], EndDate: dates[1]}
			input := workspace.Schedule{Kind: " date-range ", StartDate: " " + dates[0], EndDate: dates[1] + " ", Timezone: zone}
			propose := func(v workspace.Schedule) (*Action, error) {
				_, card, _, err := s.tool(t.Context(), p, "propose_schedule", ToolArgs{TodoID: task.ID, ExpectedRevision: task.Revision, Schedule: &v})
				return card, err
			}
			for _, bad := range []workspace.Schedule{
				{Kind: "date-range", StartDate: dates[0], EndDate: dates[1], Timezone: zone, StartAt: dates[0] + "T00:00:00Z"},
				{Kind: "date-range", StartDate: dates[0], EndDate: "2020-01-01", Timezone: zone},
				{Kind: "date-range", StartDate: "2026-02-29", EndDate: dates[1], Timezone: zone},
			} {
				if card, err := propose(bad); err == nil || card != nil {
					t.Fatalf("invalid dates reached the user: %+v", bad)
				}
			}
			card, err := propose(input)
			var draft ToolArgs
			if err != nil || card == nil || json.Unmarshal(card.Payload, &draft) != nil || draft.Schedule == nil || *draft.Schedule != want {
				t.Fatalf("shifted draft for %v in %q: %v", dates, zone, err)
			}
			for range 2 {
				if _, err := s.execute(t.Context(), p, card.ID, card.Kind, draft, nil); err != nil {
					t.Fatal(err)
				}
			}
			got, err := s.Workspace.GetTodo(t.Context(), p, task.ID)
			if err != nil || got.Schedule == nil || *got.Schedule != want || got.Revision != task.Revision+1 ||
				got.Agent != task.Agent || got.Model != task.Model || got.DueDate != task.DueDate || got.CompletedAt != nil {
				t.Fatalf("confirmation or replay changed unrelated fields %v in %q: %v", dates, zone, err)
			}
		}
	}
}

// All six orders of move/complete/reopen, with or without conflicting work.
// Only verified moves from the same turn can account for a stale board. A
// legacy retry check must never write. Replaying each decision is idempotent.
func TestPropertyAssistantSiblingMoves(t *testing.T) {
	p := identity.Principal{Kind: "session", TeamID: "team", UserID: "owner"}
	for _, order := range [][3]int{{0, 1, 2}, {0, 2, 1}, {1, 0, 2}, {1, 2, 0}, {2, 0, 1}, {2, 1, 0}} {
		for _, interference := range []string{"none", "different turn", "board changed", "task changed"} {
			s := &Service{Workspace: &workspace.Service{TodoDemo: &workspace.TodoMemory{}}}
			revision := func() int {
				b, err := s.Workspace.TodoBoard(t.Context(), p)
				if err != nil {
					t.Fatal(err)
				}
				return b.Revision
			}
			tasks := []workspace.Todo{syntheticAssistantTask(t, s, p, "move"), syntheticAssistantTask(t, s, p, "complete"), syntheticAssistantTask(t, s, p, "reopen")}
			var err error
			tasks[2], err = s.Workspace.ChangeTodo(t.Context(), p, tasks[2].ID, workspace.TodoInput{OperationID: "initial", Action: "complete", BoardRevision: revision(), ExpectedRevision: tasks[2].Revision})
			if err != nil {
				t.Fatal(err)
			}
			base := revision()
			var actions []Action
			for _, task := range tasks {
				_, card, _, err := s.tool(t.Context(), p, "propose_task_change", ToolArgs{TodoID: task.ID, ExpectedRevision: task.Revision, BoardRevision: base, ChangeAction: task.Title, ColumnID: "doing"})
				if err != nil || card == nil {
					t.Fatalf("draft %s: %v", task.Title, err)
				}
				actions = append(actions, *card)
			}
			for step, i := range order {
				card, task := actions[i], tasks[i]
				var args ToolArgs
				if err := json.Unmarshal(card.Payload, &args); err != nil {
					t.Fatal(err)
				}
				turn := actions
				if step == 1 {
					switch interference {
					case "different turn":
						turn = []Action{card}
					case "board changed":
						syntheticAssistantTask(t, s, p, "other")
					case "task changed":
						if _, err := s.Workspace.ChangeTodo(t.Context(), p, task.ID, workspace.TodoInput{Action: "comment", OperationID: "comment", ExpectedRevision: task.Revision, Todo: workspace.Todo{Body: "New evidence"}}); err != nil {
							t.Fatal(err)
						}
					}
				}
				before := revision()
				conflict := step == 1 && interference != "none"
				if step > 0 {
					card.State = "failed"
					if !legacyMoveConflict(card, mustJSON(message{"error": workspace.TodoConflictMessage})) {
						t.Fatal("legacy conflict lost")
					}
					retry, err := s.canRetryMove(t.Context(), p, card, turn)
					if err != nil || retry == conflict || revision() != before {
						t.Fatalf("order %v, %s, step %d retry=%t: %v", order, interference, step, retry, err)
					}
				}
				peers := siblingMoves(turn, card.ID, args)
				for range 2 {
					_, err := s.execute(t.Context(), p, card.ID, card.Kind, args, peers)
					if conflict && (err == nil || toolErrorCode(err) != "conflict") || !conflict && err != nil {
						t.Fatalf("order %v, %s, step %d: %v", order, interference, step, err)
					}
				}
				got, err := s.Workspace.GetTodo(t.Context(), p, task.ID)
				if err != nil {
					t.Fatal(err)
				}
				if conflict {
					if revision() != before || got.ColumnID != task.ColumnID {
						t.Fatal("conflict changed the board")
					}
					break
				}
				if revision() != before+1 || got.Revision != task.Revision+1 || got.ColumnID != []string{"doing", "done", "backlog"}[i] {
					t.Fatalf("order %v, %s, step %d repeated or lost move", order, interference, step)
				}
			}
		}
	}
}
