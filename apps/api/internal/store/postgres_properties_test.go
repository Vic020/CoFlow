package store

import (
	"encoding/json"
	"fmt"
	"math/rand"
	"reflect"
	"testing"
	"time"

	"coflow/api/internal/db"
)

// Preserve the original Postgres.List assembly as the reference implementation.
func scanReportComments(rows []db.Report, cs []db.Comment) []Report {
	out := []Report{}
	for _, r := range rows {
		v := FromDB(r)
		for _, c := range cs {
			if c.ReportID == v.ID {
				v.Comments = append(v.Comments, Comment{ParentID: c.ParentID, ID: c.ID, ReportID: c.ReportID, AuthorID: c.AuthorID, Body: c.Body, CreatedAt: c.CreatedAt.Time})
			}
		}
		out = append(out, v)
	}
	return out
}

func reportCommentRows(rng *rand.Rand, n, count int) ([]db.Report, []db.Comment) {
	rows, comments := make([]db.Report, n), make([]db.Comment, count)
	for i := range rows {
		rows[i] = db.Report{ID: fmt.Sprintf("%016x%016x", rng.Uint64(), i), TeamID: "synthetic", Title: "Review", Links: []byte("[]"), Mentions: []byte("[]")}
		rows[i].CreatedAt.Time = time.Unix(int64(n-i), 0)
	}
	for i := range comments {
		c := &comments[i]
		c.ID = fmt.Sprint(i)
		c.ReportID = "other"
		if n != 0 {
			c.ReportID = rows[rng.Intn(n)].ID
		}
		c.AuthorID, c.Body = "editor", "Synthetic reply"
		c.CreatedAt.Time = time.Unix(int64(i/2), 0)
	}
	return rows, comments
}

func TestPostgresReportAssemblyMatchesScan(t *testing.T) {
	for seed := int64(0); seed < 256; seed++ {
		rng := rand.New(rand.NewSource(seed))
		rows, comments := reportCommentRows(rng, rng.Intn(60), rng.Intn(200))
		for i := range rows {
			if i%4 == 0 {
				rows[i].Links = []byte(`[{"title":"Notes","url":"https://example.test"}]`)
				rows[i].Mentions = []byte(`["editor"]`)
			}
		}
		for i := range comments {
			if i%7 == 0 {
				comments[i].ReportID = "outside-results"
			}
			if i%3 == 2 {
				comments[i].ParentID = comments[i-1].ID
			}
		}
		want := scanReportComments(rows, comments)
		if got := assembleReports(rows, comments); !reflect.DeepEqual(got, want) {
			t.Fatalf("assembly differs at seed %d", seed)
		}
	}
}

func TestPostgresReportArraySemantics(t *testing.T) {
	if got := assembleReports(nil, nil); got == nil || len(got) != 0 {
		t.Fatalf("empty report list must be an array, got %#v", got)
	}
	for _, raw := range []string{"[]", "null", " [ ] ", "", "[", `[{"title":"Notes"}]`, `["editor"]`} {
		v := db.Report{Links: []byte(raw), Mentions: []byte(raw)}
		links, mentions := []Link{}, []string{}
		_ = json.Unmarshal(v.Links, &links)
		_ = json.Unmarshal(v.Mentions, &mentions)
		got := assembleReports([]db.Report{v}, nil)[0]
		if !reflect.DeepEqual(got.Links, links) || !reflect.DeepEqual(got.Mentions, mentions) || got.Comments == nil || len(got.Comments) != 0 {
			t.Fatalf("array semantics changed for %q: %#v", raw, got)
		}
	}
}

// Only time assembly after both SQL queries. Include report conversion, all
// allocations, and three comments per report on average, interleaved by time.
func BenchmarkPostgresReportAssembly(b *testing.B) {
	for _, n := range []int{1000, 10000} {
		rows, comments := reportCommentRows(rand.New(rand.NewSource(42)), n, 3*n)
		for _, profile := range []string{"empty_arrays", "mixed"} {
			if profile == "mixed" {
				for i := 0; i < n; i += 4 {
					rows[i].Links = []byte(`[{"title":"Notes","url":"https://example.test"}]`)
					rows[i].Mentions = []byte(`["editor"]`)
				}
			}
			for _, impl := range []struct {
				name string
				join func([]db.Report, []db.Comment) []Report
			}{{"scan", scanReportComments}, {"indexed", assembleReports}} {
				b.Run(fmt.Sprintf("%d/%s/%s", n, profile, impl.name), func(b *testing.B) {
					b.ReportAllocs()
					for b.Loop() {
						if got := impl.join(rows, comments); len(got) != n {
							b.Fatal("incomplete report list")
						}
					}
				})
			}
		}
	}
}
