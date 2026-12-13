package workspace

import (
	"coflow/api/internal/identity"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/jackc/pgx/v5"
	"sort"
	"strings"
	"time"
)

// One citation per original. Validate every excerpt before discarding duplicates.
// Never let a second citation replace a conflicting revision.
func NormalizeContextCitations(refs []ContextSource) ([]ContextSource, error) {
	out := make([]ContextSource, 0, len(refs))
	seen := map[[2]string]int{}
	for _, v := range refs {
		if contextSecret.MatchString(v.Quote) {
			return nil, identity.Invalid("来源摘录包含凭证，请移除敏感内容")
		}
		if len(v.Quote) > 2000 {
			return nil, identity.Invalid("来源摘录过长")
		}
		key := [2]string{v.Kind, v.ID}
		v.Revision = sourceVersion(v.Kind, v.Revision)
		if i, ok := seen[key]; ok {
			prev := &out[i]
			if prev.Revision != "" && v.Revision != "" && prev.Revision != v.Revision {
				return nil, contextConflict()
			}
			if prev.Revision == "" {
				prev.Revision = v.Revision
			}
			if prev.Quote == "" {
				prev.Quote = v.Quote
			}
			continue
		}
		seen[key] = len(out)
		out = append(out, v)
	}
	return out, nil
}

// Keep the original page size for clients that omit limit.
const extractionPageSize = 10

type ExtractionSource struct {
	Covered   bool      `json:"covered"`
	Kind      string    `json:"kind"`
	ID        string    `json:"id"`
	Revision  string    `json:"revision"`
	Title     string    `json:"title"`
	UpdatedAt time.Time `json:"updated_at"`
}
type ExtractionPlan struct {
	Snapshot string             `json:"snapshot"`
	Items    []ExtractionSource `json:"items"`
	Total    int                `json:"total"`
	Skipped  int                `json:"skipped"`
}

// The plan is a read-only snapshot of original records. It never returns bodies or
// writes a checkpoint. Only citations in visible, current knowledge count as coverage.
func (s *Service) ContextExtractionPlan(ctx context.Context, p identity.Principal, f ContextFilter, mode, from, to, zone string) (ExtractionPlan, error) {
	plan := ExtractionPlan{Items: []ExtractionSource{}}
	if p.Kind != "session" || !p.Can("context:read") {
		return plan, identity.Denied("一键 AI 操作需要网页登录")
	}
	if (mode != "incremental" && mode != "history") || f.Offset < 0 || len(f.Project) > 160 || len(f.Member) > 160 || len(f.Domain) > 160 {
		return plan, identity.Invalid("AI 操作范围无效")
	}
	if f.Limit == 0 {
		f.Limit = extractionPageSize
	}
	if f.Limit < 1 || f.Limit > 100 || len(f.Q) > 480 || (f.Kind != "" && f.Kind != "todo" && f.Kind != "report" && f.Kind != "calendar") || (f.State != "" && f.State != "all" && f.State != "covered" && f.State != "pending") {
		return plan, identity.Invalid("AI 操作范围无效")
	}
	if f.State == "" && mode == "incremental" {
		f.State = "pending"
	}
	query := strings.ToLower(strings.TrimSpace(f.Q))
	var start, end time.Time
	if mode == "history" {
		loc, e := time.LoadLocation(zone)
		if e != nil || zone == "" || zone == "Local" {
			return plan, identity.Invalid("时区无效")
		}
		a, aErr := time.ParseInLocation("2006-01-02", from, loc)
		b, bErr := time.ParseInLocation("2006-01-02", to, loc)
		if aErr != nil || bErr != nil || b.Before(a) {
			return plan, identity.Invalid("日期范围无效")
		}
		start, end = a, b.AddDate(0, 0, 1)
	}
	covered := map[[3]string]bool{}
	docs, e := s.contextEntries(ctx, p, ContextFilter{Project: f.Project})
	if e != nil {
		return plan, e
	}
	for _, doc := range docs {
		if doc.State != "active" && doc.State != "pending" {
			continue
		}
		for _, ref := range doc.Sources {
			if !ref.Changed && !ref.Archived {
				covered[[3]string{ref.Kind, ref.ID, ref.Revision}] = true
			}
		}
	}
	add := func(v ExtractionSource) {
		if f.Kind != "" && v.Kind != f.Kind || query != "" && !strings.Contains(strings.ToLower(v.Title), query) {
			return
		}
		if mode == "history" && (v.UpdatedAt.Before(start) || !v.UpdatedAt.Before(end)) {
			return
		}
		v.Covered = covered[[3]string{v.Kind, v.ID, v.Revision}]
		if f.State == "covered" && !v.Covered {
			return
		}
		if f.State == "pending" && v.Covered {
			plan.Skipped++
			return
		}
		plan.Items = append(plan.Items, v)
	}
	match := func(project, member string, domains []string) bool {
		return (f.Project == "" || f.Project == project) && (f.Member == "" || f.Member == member) && (f.Domain == "" || stringIn(domains, f.Domain))
	}
	if (f.Kind == "" || f.Kind == "todo") && p.Can("todos:read") {
		todos, e := s.Todos(ctx, p)
		if e != nil {
			return plan, e
		}
		for _, t := range todos {
			if !t.Archived && match(t.ProjectID, t.AssigneeID, t.Domains) {
				add(ExtractionSource{Kind: "todo", ID: t.ID, Revision: fmt.Sprint(t.Revision), Title: t.Title, UpdatedAt: t.UpdatedAt})
			}
		}
	}
	e = s.eventTransaction(ctx, p, func(tx pgx.Tx, b *TodoBoard) error {
		if tx == nil {
			return errors.New("database required for extraction planning")
		}
		if (f.Kind == "" || f.Kind == "report") && p.Can("reports:read") {
			rows, err := tx.Query(ctx, `SELECT id,title,updated_at FROM reports WHERE team_id=$1 AND deleted_at IS NULL AND ($2='' OR project_id=$2) AND ($3='' OR $3=ANY(domains) OR domain=$3) AND ($4='' OR author_id=$4)`, p.TeamID, f.Project, f.Domain, f.Member)
			if err != nil {
				return err
			}
			defer rows.Close()
			for rows.Next() {
				v := ExtractionSource{Kind: "report"}
				if err = rows.Scan(&v.ID, &v.Title, &v.UpdatedAt); err != nil {
					return err
				}
				v.Revision = v.UpdatedAt.UTC().Format(time.RFC3339Nano)
				add(v)
			}
			if err = rows.Err(); err != nil {
				return err
			}
		}
		if (f.Kind == "" || f.Kind == "calendar") && p.Can("calendar:read") {
			rows, err := tx.Query(ctx, `SELECT document - 'history' - 'body' - 'links' - 'report_ids' - 'todo_ids' FROM calendar_events WHERE team_id=$1`, p.TeamID)
			if err != nil {
				return err
			}
			defer rows.Close()
			for rows.Next() {
				var raw []byte
				var v CalendarEvent
				if err = rows.Scan(&raw); err != nil {
					return err
				}
				if err = json.Unmarshal(raw, &v); err != nil {
					return err
				}
				if !v.Archived && match(v.ProjectID, v.AssigneeID, v.Domains) {
					add(ExtractionSource{Kind: "calendar", ID: v.ID, Revision: fmt.Sprint(v.Revision), Title: v.Title, UpdatedAt: v.UpdatedAt})
				}
			}
			return rows.Err()
		}
		return nil
	})
	if e != nil {
		return ExtractionPlan{}, e
	}
	sort.Slice(plan.Items, func(i, j int) bool {
		a, b := plan.Items[i], plan.Items[j]
		if a.UpdatedAt.Equal(b.UpdatedAt) {
			if a.Kind == b.Kind {
				return a.ID < b.ID
			}
			return a.Kind < b.Kind
		}
		return a.UpdatedAt.After(b.UpdatedAt)
	})
	// Never mix pages from different revisions when selecting all.
	snapshot, _ := json.Marshal(plan.Items)
	plan.Snapshot = identity.Hash(string(snapshot))
	plan.Total = len(plan.Items)
	first := min(f.Offset, plan.Total)
	plan.Items = plan.Items[first:min(first+f.Limit, plan.Total)]
	return plan, nil
}
