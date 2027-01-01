package workspace

import (
	"encoding/json"
	"fmt"
	"slices"
	"testing"
	"time"

	"coflow/api/internal/identity"
)

// Task and project mandates, two projects, two grantees, three lifecycles.
// Lists keep history for participants. Agent handoff gets only live mandates
// in the selected project, without history. A team role alone is not a grant
// for an Agent token.
func TestPropertyDelegationVisibility(t *testing.T) {
	now := time.Now().UTC()
	board := newTodoBoard()
	for _, project := range []string{"alpha", "beta"} {
		board.Tasks = append(board.Tasks, Todo{ID: project + "-task", ProjectID: project, CreatorID: "owner", ColumnID: "backlog"})
		for _, member := range []string{"a", "b"} {
			for _, scope := range []string{"project", "task"} {
				for _, state := range []string{"live", "expired", "revoked"} {
					d := Delegation{ID: project + "/" + member + "/" + scope + "/" + state,
						MemberID: member, GrantorID: "owner", ExpiresAt: now.Add(time.Hour),
						Actions: []string{"move"}, History: []TodoEvent{{Action: "grant"}}}
					if scope == "project" {
						d.ProjectID = project
					} else {
						d.TodoID = project + "-task"
					}
					switch state {
					case "expired":
						d.ExpiresAt = now.Add(-time.Hour)
					case "revoked":
						d.RevokedAt = &now
					}
					board.Delegations = append(board.Delegations, d)
				}
			}
		}
	}
	s := Service{TodoDemo: &TodoMemory{board: board}}
	for _, user := range []string{"owner", "a", "b", "outside", "admin"} {
		for _, kind := range []string{"token", "session"} {
			p := identity.Principal{Kind: kind, UserID: user, Role: "member", TeamID: "synthetic", Scopes: []string{"todos:read"}}
			if user == "admin" {
				p.Role = "admin"
			}
			list, err := s.Delegations(t.Context(), p)
			var want []string
			for _, d := range board.Delegations {
				if user == "owner" || user == d.MemberID || user == "admin" && kind == "session" {
					want = append(want, d.ID)
				}
			}
			var got []string
			for _, d := range list {
				got = append(got, d.ID)
				if len(d.History) != 1 {
					t.Fatalf("%s/%s lost history", kind, user)
				}
			}
			if err != nil || !slices.Equal(got, want) {
				t.Fatalf("%s/%s list %v, want %v: %v", kind, user, got, want, err)
			}
			if kind == "session" {
				continue
			}
			for _, project := range []string{"alpha", "beta"} {
				handoff, err := s.Handoff(t.Context(), p, nil, project, "")
				if err != nil {
					t.Fatal(err)
				}
				var live, expected []string
				for _, d := range handoff["delegations"].([]Delegation) {
					live = append(live, d.ID)
					if len(d.History) != 0 {
						t.Fatal("unexpected handoff history")
					}
				}
				for _, member := range []string{"a", "b"} {
					if user == "owner" || user == member {
						expected = append(expected, project+"/"+member+"/project/live", project+"/"+member+"/task/live")
					}
				}
				if !slices.Equal(live, expected) {
					t.Fatalf("%s/%s handoff %v, want %v", user, project, live, expected)
				}
			}
			p.Scopes = []string{"calendar:read"}
			if list, err := s.Delegations(t.Context(), p); err == nil || len(list) != 0 {
				t.Fatal("delegation list without task scope")
			}
			handoff, err := s.Handoff(t.Context(), p, nil, "alpha", "")
			if err != nil || handoff["delegations"] != nil {
				t.Fatalf("unexpected delegation section without task scope: %v", err)
			}
		}
	}
}

// Exercise the business operations used by CLI task management. A delayed
// repeat of any prior command must not undo subsequent edits or add events.
func TestPropertyDelegatedTaskReplay(t *testing.T) {
	for _, scope := range []string{"project", "task"} {
		for _, kind := range []string{"session", "token"} {
			p := identity.Principal{Kind: kind, TeamID: "team", UserID: "member", Scopes: []string{"todos:read", "todos:write"}}
			board := newTodoBoard()
			board.Tasks = []Todo{{ID: "t", Title: "Project task", CreatorID: "owner", ProjectID: "alpha", ColumnID: "backlog", Revision: 1}}
			d := Delegation{ID: "grant", GrantorID: "owner", MemberID: p.UserID, Actions: []string{"schedule", "move", "comment"}, ExpiresAt: time.Now().Add(time.Hour)}
			if scope == "task" {
				d.TodoID = "t"
			} else {
				d.ProjectID = "alpha"
			}
			board.Delegations = []Delegation{d}
			s := Service{TodoDemo: &TodoMemory{board: board}}
			var commands []TodoInput
			for i, change := range []map[string]any{
				{"action": "edit", "schedule": Schedule{Kind: "date-range", StartDate: "2028-02-29", EndDate: "2028-02-29"}},
				{"action": "move", "column_id": "doing"},
				{"action": "complete"},
				{"action": "comment", "body": "Delivered"},
				{"action": "reopen"},
				{"action": "edit", "schedule": nil},
			} {
				change["operation_id"] = fmt.Sprintf("step-%d", i)
				change["expected_revision"] = 1 + i
				change["board_revision"] = s.TodoDemo.board.Revision
				raw, err := json.Marshal(change)
				var in TodoInput
				if err != nil || json.Unmarshal(raw, &in) != nil {
					t.Fatal("bad command fixture")
				}
				commands = append(commands, in)
				for _, cmd := range commands {
					if _, err = s.ChangeTodo(t.Context(), p, "t", cmd); err != nil {
						t.Fatalf("%s/%s step %d: %v", scope, kind, i, err)
					}
				}
				got := s.TodoDemo.board.Tasks[0]
				column := []string{"backlog", "doing", "done", "done", "doing", "doing"}[i]
				if got.Revision != i+2 || len(got.History) != i+1 || got.ColumnID != column ||
					(got.CompletedAt != nil) != (column == "done") || (got.Schedule == nil) != (i == 5) ||
					(i >= 3 && len(got.Comments) != 1) {
					t.Fatalf("%s/%s delayed replay changed task at step %d", scope, kind, i)
				}
			}
		}
	}
}
