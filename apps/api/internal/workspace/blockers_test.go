package workspace

import (
	"fmt"
	"math/rand"
	"testing"
	"time"

	"coflow/api/internal/identity"
)

// Keep the original linear lookup as an independent oracle and benchmark.
func blockedByScan(board *TodoBoard, t Todo) bool {
	for _, v := range t.Blockers {
		if v.TodoID != "" {
			x := board.task(v.TodoID)
			if x == nil || x.Archived || x.CompletedAt == nil {
				return true
			}
		} else if v.ResolvedAt == nil {
			return true
		}
	}
	return false
}

func TestTodoBlockersMatchLinearScan(t *testing.T) {
	at := time.Unix(1, 0)
	for seed := int64(0); seed < 256; seed++ {
		rng := rand.New(rand.NewSource(seed))
		board := &TodoBoard{Tasks: make([]Todo, rng.Intn(128))}
		// Include duplicate IDs, missing dependencies, archived completions
		// and old manual resolution dates on task references.
		for i := range board.Tasks {
			task := &board.Tasks[i]
			task.ID = fmt.Sprint(rng.Intn(80))
			task.Archived = rng.Intn(4) == 0
			if rng.Intn(2) == 0 {
				task.CompletedAt = &at
			}
		}
		check := blockerCheck{board: board}
		for i := 0; i < 128; i++ {
			task := Todo{Blockers: make([]TodoBlocker, rng.Intn(maxTodoBlockers+1))}
			for j := range task.Blockers {
				if rng.Intn(4) != 0 {
					task.Blockers[j].TodoID = fmt.Sprint(rng.Intn(90))
				}
				if rng.Intn(2) == 0 {
					task.Blockers[j].ResolvedAt = &at
				}
			}
			want := blockedByScan(board, task)
			if check.blocked(task.Blockers) != want || blocked(board, task) != want {
				t.Fatalf("seed %d, step %d: expected blocked=%t", seed, i, want)
			}
		}
	}
}

func TestTodoBlockersRefreshAcrossViews(t *testing.T) {
	board := newTodoBoard()
	board.Tasks = append(board.Tasks, Todo{ID: "source", ProjectID: "other"})
	for i := 0; i < 30; i++ {
		board.Tasks = append(board.Tasks, Todo{ID: fmt.Sprint(i), ProjectID: "work", Blockers: []TodoBlocker{{TodoID: "source"}}})
	}
	s := &Service{TodoDemo: &TodoMemory{board: board}}
	user := identity.Principal{Kind: "demo"}
	q := calendarQuery(t, "kind=todo&project=work&unscheduled=true&from=2026-01-01&to=2026-01-02")
	at := time.Unix(1, 0)
	for _, completed := range []*time.Time{nil, &at, nil} {
		s.TodoDemo.board.Tasks[0].CompletedAt = completed
		tasks, err := s.Todos(t.Context(), user)
		if err != nil || len(tasks) != 31 {
			t.Fatal("Todo list", len(tasks), err)
		}
		page, err := s.CalendarSchedule(t.Context(), user, q)
		if err != nil || len(page.Items) != 30 {
			t.Fatal("Calendar schedule", len(page.Items), err)
		}
		for i := range page.Items {
			if tasks[i+1].Blocked != (completed == nil) || page.Items[i].Blocked != (completed == nil) {
				t.Fatal("dependency status did not track completion or reopening")
			}
		}
	}
	limited := identity.Principal{Kind: "token", GrantProject: "work", Scopes: []string{"todos:read"}}
	tasks, err := s.Todos(t.Context(), limited)
	if err != nil || len(tasks) != 30 {
		t.Fatal("scoped Todo list", len(tasks), err)
	}
	for _, task := range tasks {
		if task.Blocked || len(task.Blockers) != 0 {
			t.Fatal("limited grant exposed a dependency")
		}
	}
}

// Each three-step workflow has a completed first step, a ready second step,
// and a third step waiting for the second. Time the full board lookup pass.
func BenchmarkTodoBlockers(b *testing.B) {
	for _, n := range []int{100, 5000, 10000} {
		b.Run(fmt.Sprint(n), func(b *testing.B) {
			rng := rand.New(rand.NewSource(42))
			done := time.Unix(1, 0)
			board := &TodoBoard{Tasks: make([]Todo, n)}
			for i := range board.Tasks {
				task := &board.Tasks[i]
				task.ID = fmt.Sprintf("%016x%016x", rng.Uint64(), i)
				if i%3 == 0 {
					task.CompletedAt = &done
				} else {
					task.Blockers = []TodoBlocker{{TodoID: board.Tasks[i-1].ID}}
				}
			}
			b.Run("scan", func(b *testing.B) {
				for b.Loop() {
					count := 0
					for _, task := range board.Tasks {
						if blockedByScan(board, task) {
							count++
						}
					}
					if count != n/3 {
						b.Fatal("unexpected blocked task count", count)
					}
				}
			})
			b.Run("indexed", func(b *testing.B) {
				for b.Loop() {
					check := blockerCheck{board: board}
					count := 0
					for _, task := range board.Tasks {
						if check.blocked(task.Blockers) {
							count++
						}
					}
					if count != n/3 {
						b.Fatal("unexpected blocked task count", count)
					}
				}
			})
		})
	}
}
