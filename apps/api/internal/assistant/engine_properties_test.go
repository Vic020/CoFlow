package assistant

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math/rand/v2"
	"slices"
	"strings"
	"testing"

	"coflow/api/internal/identity"
	"coflow/api/internal/workspace"
)

// A slow full-JSON oracle checks the exact byte boundary, complete request/
// result pairs, the newest oversized group, and checkpoint restoration.
func TestPropertyEvidenceWindow(t *testing.T) {
	r := rand.New(rand.NewPCG(7, 32))
	var w evidenceWindow
	var groups [][]message
	var notes []string
	for i := range 96 {
		id := fmt.Sprint(i)
		group := []message{{"role": "assistant", "id": id}, {"role": "tool", "tool_call_id": id, "content": ""}}
		if i < 2 {
			// Exactly 64,000 bytes for the first two groups. The third must evict.
			group[1]["content"] = strings.Repeat("x", 32000-(i+1)-len(mustJSON(group)))
		} else {
			for j := range 1 + r.IntN(3) {
				body := fmt.Sprintf("%d/%d ", i, j) + strings.Repeat("文本\n<&>🎯", 1+r.IntN(450))
				if i%17 == 0 {
					body = strings.Repeat("大", 22000)
				}
				if j == 0 {
					group[1]["content"] = body
				} else {
					group = append(group, message{"type": "function_call", "call_id": id}, message{"type": "function_call_output", "call_id": id, "output": body})
				}
			}
		}
		groups = append(groups, group)
		if i == 1 && len(mustJSON(groups)) != 64000 {
			t.Fatal("invalid fixture")
		}
		trimmed := false
		for len(groups) > 1 && len(mustJSON(groups)) > 64000 {
			for j := 1; j < len(groups[0]); j += 2 {
				msg := groups[0][j]
				text := str(msg, "content") + str(msg, "output")
				if runes := []rune(text); len(runes) > 320 {
					text = string(runes[:320]) + "…"
				}
				notes = append(notes, text)
			}
			notes = notes[max(0, len(notes)-24):]
			groups = groups[1:]
			trimmed = true
		}
		if w.push(group) != trimmed || !slices.Equal(w.Notes, notes) || !bytes.Equal(mustJSON(w.Groups), mustJSON(groups)) {
			t.Fatalf("window diverged at group %d", i)
		}
		if i%7 == 1 {
			var restored evidenceWindow
			if err := json.Unmarshal(mustJSON(w), &restored); err != nil {
				t.Fatal(err)
			}
			w = restored
		}
	}
}

// Escaped text, multi-byte characters, empty lists and individually oversized
// rows. Pagination must make progress, keep every row whole and respect count
// and byte limits except when the first row alone requires the outer check.
func TestPropertySourcePages(t *testing.T) {
	r := rand.New(rand.NewPCG(5, 18))
	for trial := range 32 {
		rows := make([]string, r.IntN(54))
		if trial == 0 {
			rows = nil
		}
		for i := range rows {
			rows[i] = strings.Repeat("汉\n<&>", r.IntN(1+trial*14))
			if i%29 == 28 {
				rows[i] = strings.Repeat("大", 21000)
			}
		}
		for offset := 0; ; {
			start, end := sourceWindow(offset, rows)
			if start != offset || end > len(rows) || end-start > 20 || (offset < len(rows) && end <= start) {
				t.Fatalf("trial %d offset %d invalid page [%d:%d]", trial, offset, start, end)
			}
			if end-start > 1 && len(mustJSON(rows[start:end]))-1 > toolResultBytes-2048 {
				t.Fatalf("trial %d oversized page [%d:%d]", trial, start, end)
			}
			if end == len(rows) {
				break
			}
			offset = end
		}
	}
}

// Agent backfills can repeat a date with a different report, Todo or value.
// Only identical sourced measurements are duplicates. Preserve conflicting
// readings for review, zero as a real measurement and stable order per date.
func TestPropertyMilestoneBackfill(t *testing.T) {
	type point = workspace.MilestonePoint
	r := rand.New(rand.NewPCG(22, 9))
	for trial := range 128 {
		points := make([]point, 32)
		for i := range points {
			v := float64(r.IntN(3))
			points[i] = point{Date: fmt.Sprintf("2026-01-%02d", 1+r.IntN(3)), Report: fmt.Sprint(r.IntN(3)), Todo: fmt.Sprint(r.IntN(2)), Value: &v, Note: fmt.Sprint(i)}
			switch r.IntN(10) {
			case 0:
				points[i].Value = nil
			case 1:
				points[i].Report = ""
			}
		}
		saved, proposed := points[:8], points[8:]
		got, _ := missingMeasurements(saved, proposed)
		var want []point
		for _, p := range proposed {
			same := func(q point) bool {
				return p.Report != "" && p.Report == q.Report && p.Todo == q.Todo && p.Date == q.Date && p.Value != nil && q.Value != nil && *p.Value == *q.Value
			}
			if !slices.ContainsFunc(saved, same) && !slices.ContainsFunc(want, same) {
				want = append(want, p)
			}
		}
		slices.SortStableFunc(want, func(a, b point) int { return strings.Compare(a.Date, b.Date) })
		if !slices.Equal(got, want) {
			t.Fatalf("trial %d discarded or duplicated a reading", trial)
		}
	}
}

// Enumerate all 8 kinds × 2 visibilities × 4 omission patterns for new and
// existing entries. Only an update may inherit classification, always from
// the exact saved revision. A proposed "active" state must stay pending.
func TestPropertyContextDraftClassification(t *testing.T) {
	p := identity.Principal{Kind: "demo", TeamID: "demo", UserID: "synthetic"}
	for _, kind := range []string{"background", "decision", "rule", "conclusion", "risk", "date", "document", "index"} {
		for _, visibility := range []string{"personal", "team"} {
			s := Service{Workspace: &workspace.Service{TodoDemo: &workspace.TodoMemory{}}}
			entry := workspace.ContextEntry{SourceID: "original", Title: "Example", Body: "Synthetic", State: "active", Kind: kind, Visibility: visibility}
			saved, err := s.Workspace.ChangeContext(t.Context(), p, "", workspace.ContextInput{ContextEntry: entry, OperationID: "create"})
			if err != nil {
				t.Fatal(err)
			}
			for mask := range 4 {
				for _, update := range []bool{false, true} {
					k := entry
					k.SourceID = ""
					if mask&1 != 0 {
						k.Kind = ""
					}
					if mask&2 != 0 {
						k.Visibility = ""
					}
					args := ToolArgs{Knowledge: &k}
					if update {
						args.ContextID, args.ExpectedRevision = saved.ID, saved.Revision
					}
					_, draft, _, err := s.tool(t.Context(), p, "propose_context", args)
					if !update && mask != 0 {
						if err == nil || draft != nil {
							t.Fatalf("new %s/%s with omissions %d reached preview", kind, visibility, mask)
						}
						continue
					}
					var got ToolArgs
					if err != nil || draft == nil || json.Unmarshal(draft.Payload, &got) != nil || got.Knowledge == nil ||
						got.Knowledge.Kind != kind || got.Knowledge.Visibility != visibility || got.Knowledge.State != "pending" {
						t.Fatalf("invalid draft %s/%s omissions %d update=%v: %v", kind, visibility, mask, update, err)
					}
				}
			}
		}
	}
}

// Walk a growing conversation, including interrupted turns and a final reply
// larger than the history window. Exact recent turns stay paired with the
// preceding failed request, including its server status. The prefix survives.
func TestPropertyHistoryWindow(t *testing.T) {
	r := rand.New(rand.NewPCG(6, 72))
	var turns []Turn
	for i := range 48 {
		turn := Turn{User: fmt.Sprintf("请求-%d", i), Reply: strings.Repeat("结果🎯", 1+r.IntN(630))}
		if i%13 == 0 {
			turn.Reply = strings.Repeat("答", 11000)
		}
		if i%2 == 0 {
			turn.Previous = &UnansweredTurn{Message: fmt.Sprintf("interrupted-%d", i), Failure: &Failure{Code: "timeout"}}
		}
		turns = append(turns, turn)
		msgs := historyWindow([]message{{"role": "system", "content": "prefix"}}, turns)
		remaining := 32000
		for j := i; j >= 0; j-- {
			x := turns[j]
			remaining -= len(x.User) + len(x.Reply)
			if j < i && remaining < 0 {
				if len(msgs) != 2 || msgs[1]["role"] != "user" {
					t.Fatalf("trial %d older history missing or unbounded", i)
				}
				msgs = msgs[:1]
				break
			}
			end := len(msgs)
			if end < 2 || msgs[end-2]["content"] != x.User || msgs[end-1]["content"] != x.Reply {
				t.Fatalf("trial %d lost turn %d", i, j)
			}
			msgs = msgs[:end-2]
			if x.Previous != nil {
				end = len(msgs)
				if end < 2 || msgs[end-2]["role"] != "user" || msgs[end-1]["role"] != "system" ||
					!strings.Contains(str(msgs[end-2], "content"), x.Previous.Message) || !strings.Contains(str(msgs[end-1], "content"), "timeout") {
					t.Fatalf("trial %d lost previous failure at %d", i, j)
				}
				msgs = msgs[:end-2]
			}
		}
		if len(msgs) != 1 || msgs[0]["content"] != "prefix" {
			t.Fatalf("trial %d changed prefix", i)
		}
	}
}
