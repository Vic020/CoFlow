package store

import (
	"encoding/json"
	"errors"
	"fmt"
	"math/rand"
	"os"
	"slices"
	"strings"
	"testing"
	"time"
)

func exampleReport(n int) Report {
	at := time.Unix(1700000000+int64(n), 0).UTC()
	id := fmt.Sprint(n)
	return Report{ID: id, SourceID: id, TeamID: "example", AuthorID: "writer", Title: "Summary",
		CreatedAt: at, UpdatedAt: at, Domains: []string{"Design"}, TodoIDs: []string{"task"},
		TodoMoves: []TodoMove{{ID: "task", ColumnID: "doing"}}, Links: []Link{{Title: "Notes"}},
		Mentions: []string{"editor"}, ClassificationInput: json.RawMessage(`{"type":"daily"}`),
		Comments: []Comment{{ID: "comment", ReportID: id, CreatedAt: at, Body: "Review"}}}
}

func BenchmarkMemoryReportList(b *testing.B) {
	for _, n := range []int{256, 8192, 48000} {
		b.Run(fmt.Sprint(n), func(b *testing.B) {
			var m Memory
			for i := range 100 {
				r := exampleReport(i)
				r.Body = strings.Repeat("项目进展", n/12) + r.ID
				m.reports = append(m.reports, r)
			}
			b.ReportAllocs()
			for b.Loop() {
				got, err := m.List(b.Context(), "example")
				if err != nil || len(got) != 100 || got[0].ID != "99" {
					b.Fatal("incomplete list")
				}
			}
		})
	}
}

// Every returned snapshot owns mutable storage. Caller edits must not mutate
// another snapshot or silently bypass the conditional-write protocol.
func TestReportSnapshotIsolation(t *testing.T) {
	var m Memory
	r := exampleReport(1)
	edit := func(v Report) {
		v.TodoIDs[0] = "x"
		v.TodoMoves[0].ID = "x"
		v.Links[0].Title = "x"
		v.Mentions[0] = "x"
		v.Domains[0] = "x"
		v.ClassificationInput[2] = 'x'
		if len(v.Comments) > 0 {
			v.Comments[0].Body = "x"
			if v.Comments[0].DeletedAt != nil {
				*v.Comments[0].DeletedAt = time.Time{}
			}
		}
	}
	saved, err := m.Save(t.Context(), r)
	if err != nil {
		t.Fatal(err)
	}
	when := r.CreatedAt
	_, err = m.Comment(t.Context(), r.TeamID, Comment{ReportID: r.ID, Body: "original", CreatedAt: when, DeletedAt: &when})
	if err != nil {
		t.Fatal(err)
	}
	snapshot := func() Report {
		v, err := m.Get(t.Context(), r.TeamID, r.ID)
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	expected, _ := json.Marshal(snapshot())
	edit(r)
	edit(saved)
	edit(snapshot())
	when = time.Time{}
	actual, _ := json.Marshal(snapshot())
	if !slices.Equal(expected, actual) {
		t.Fatal("report retains mutable data owned by its caller")
	}
	if _, err = m.Get(t.Context(), "other", r.ID); !errors.Is(err, ErrNotFound) {
		t.Fatal("report escaped team")
	}
}

// Exercise stale, tied and advancing timestamps across mixed operations.
func TestReportRevisionProperties(t *testing.T) {
	for seed := range int64(64) {
		rng := rand.New(rand.NewSource(seed))
		var m Memory
		r := exampleReport(1)
		ctx := t.Context()
		last, err := m.Save(ctx, r)
		if err != nil {
			t.Fatal(err)
		}
		var prior []time.Time
		for step := range 32 {
			next := last.UpdatedAt.Add(time.Duration(rng.Intn(5)-2) * time.Microsecond)
			prior = append(prior, last.UpdatedAt)
			if rng.Intn(2) == 0 {
				_, err = m.Comment(ctx, r.TeamID, Comment{ID: fmt.Sprint(step), ReportID: r.ID, CreatedAt: next})
			} else {
				r.UpdatedAt = next
				r.Condition.ExpectedUpdatedAt = &last.UpdatedAt
				_, err = m.Save(ctx, r)
			}
			if err != nil {
				t.Fatal(err)
			}
			got, err := m.Get(ctx, r.TeamID, r.ID)
			if err != nil || !got.UpdatedAt.After(last.UpdatedAt) || got.ID != r.ID || !got.CreatedAt.Equal(r.CreatedAt) {
				t.Fatalf("seed=%d step=%d last=%s input=%s got=%s: %v", seed, step, last.UpdatedAt, next, got.UpdatedAt, err)
			}
			for _, cond := range []ReportCondition{{CreateOnly: true}, {ExpectedUpdatedAt: &prior[rng.Intn(len(prior))]}} {
				r.Condition = cond
				if _, err := m.Save(ctx, r); !errors.Is(err, ErrReportConflict) {
					t.Fatalf("seed=%d step=%d accepted stale write", seed, step)
				}
			}
			last = got
		}
	}
}

// The guard observes only presence, create-only, and three equivalence
// classes of expected timestamp. Enumerate the complete quotient.
func TestReportConditionTruthTable(t *testing.T) {
	now := time.Unix(1234567, 1000).UTC()
	same := now.In(time.FixedZone("other", 3600))
	different := now.Add(-time.Microsecond)
	for _, create := range []bool{false, true} {
		for _, current := range []Report{{}, {ID: "existing", UpdatedAt: now}} {
			for i, expected := range []*time.Time{nil, &same, &different} {
				condition := ReportCondition{CreateOnly: create, ExpectedUpdatedAt: expected}
				accept := i == 0
				if current.ID != "" {
					accept = !create && i != 2
				}
				err := condition.Check(current)
				if (accept && err != nil) || (!accept && !errors.Is(err, ErrReportConflict)) {
					t.Fatalf("id=%q create=%t expected case=%d: %v", current.ID, create, i, err)
				}
			}
		}
	}
}

func TestReportPersistFailureLeavesSnapshotIntact(t *testing.T) {
	var m Memory
	first := exampleReport(1)
	if _, err := m.Save(t.Context(), first); err != nil {
		t.Fatal(err)
	}
	// A directory cannot be replaced by the regular temp file, even as root.
	m.path = t.TempDir() + "/directory"
	if err := os.Mkdir(m.path, 0700); err != nil {
		t.Fatal(err)
	}
	baseline, err := json.Marshal(m.reports)
	if err != nil {
		t.Fatal(err)
	}
	for _, change := range []string{"insert", "edit", "comment"} {
		switch change {
		case "insert":
			_, err = m.Save(t.Context(), exampleReport(2))
		case "edit":
			first.Body = "edited"
			_, err = m.Save(t.Context(), first)
		case "comment":
			_, err = m.Comment(t.Context(), first.TeamID, Comment{ReportID: first.ID, Body: "ignored"})
		}
		got, marshalErr := json.Marshal(m.reports)
		if err == nil || marshalErr != nil || !slices.Equal(got, baseline) {
			t.Fatalf("%s: failed write changed the snapshot or succeeded", change)
		}
	}
}
