package assistant

import (
	"context"
	"encoding/json"
	"errors"
	"net/url"
	"sort"
	"strings"
	"time"

	"coflow/api/internal/identity"
	"coflow/api/internal/store"
	"coflow/api/internal/workspace"
)

type Link struct {
	Title string `json:"title"`
	URL   string `json:"url"`
}
type Action struct {
	Retryable bool            `json:"retryable,omitempty"`
	Available *bool           `json:"available,omitempty"`
	DecidedAt *time.Time      `json:"decided_at,omitempty"`
	ID        string          `json:"id"`
	Kind      string          `json:"kind"`
	Title     string          `json:"title"`
	Payload   json.RawMessage `json:"payload"`
	State     string          `json:"state"`
	Result    any             `json:"result,omitempty"`
}
type ToolArgs struct {
	UncoveredDates       []string                   `json:"uncovered_dates,omitempty"`
	CollectedReports     []workspace.MilestoneRef   `json:"collected_reports,omitempty"`
	OrganizedMilestone   bool                       `json:"organized_milestone,omitempty"`
	Repeat               *workspace.RepeatRule      `json:"repeat,omitempty"`
	RepeatDates          []string                   `json:"repeat_dates,omitempty"`
	MilestoneID          string                     `json:"milestone_id,omitempty"`
	Milestone            *workspace.MilestoneChange `json:"milestone,omitempty"`
	Agent                string                     `json:"agent"`
	Model                string                     `json:"model"`
	Metric               string                     `json:"metric"`
	GroupBy              string                     `json:"group_by"`
	Group                string                     `json:"group"`
	EventID              string                     `json:"event_id"`
	ContextState         string                     `json:"state"`
	ContextID            string                     `json:"context_id"`
	Knowledge            *workspace.ContextEntry    `json:"knowledge,omitempty"`
	ChangeAction         string                     `json:"change_action"`
	BoardRevision        int                        `json:"board_revision"`
	AssigneeID           string                     `json:"assignee_id"`
	AssigneeName         string                     `json:"assignee_name,omitempty"`
	OriginalAssigneeName string                     `json:"original_assignee_name,omitempty"`
	OriginalAssigneeID   string                     `json:"original_assignee_id,omitempty"`
	OriginalColumnName   string                     `json:"original_column_name,omitempty"`
	Domain               string                     `json:"domain"`
	MemberID             string                     `json:"member_id"`
	ReportID             string                     `json:"report_id"`
	Revision             string                     `json:"revision"`
	ProjectName          string                     `json:"project_name,omitempty"`
	ColumnName           string                     `json:"column_name,omitempty"`
	OriginalSchedule     *workspace.Schedule        `json:"original_schedule,omitempty"`
	ProjectID            string                     `json:"project_id"`
	Q                    string                     `json:"q"`
	Offset               int                        `json:"offset"`
	From                 string                     `json:"from"`
	To                   string                     `json:"to"`
	Timezone             string                     `json:"timezone"`
	Cursor               string                     `json:"cursor"`
	Title                string                     `json:"title"`
	Body                 string                     `json:"body"`
	ColumnID             string                     `json:"column_id"`
	TodoID               string                     `json:"todo_id"`
	ExpectedRevision     int                        `json:"expected_revision"`
	Schedule             *workspace.Schedule        `json:"schedule"`
	TodoIDs              []string                   `json:"todo_ids"`
}

// Echo the effective scope after page defaults and extraction restrictions.
// A zero result only describes this scope, not the whole project.
func (a ToolArgs) filters() map[string]string {
	return map[string]string{"project_id": a.ProjectID, "domain": a.Domain, "member_id": a.MemberID}
}

type statisticsPage struct {
	workspace.StatisticsResult
	Filters map[string]string `json:"applied_filters"`
}

func (s *Service) tool(ctx context.Context, p identity.Principal, name string, a ToolArgs, drafts ...Action) (any, *Action, []Link, error) {
	links := []Link{}
	switch name {
	case "read_milestones", "propose_milestone":
		return s.milestoneTool(ctx, p, name, a, drafts)
	case "read_statistics":
		v, e := s.Workspace.Statistics(ctx, p, workspace.StatisticsQuery{CalendarQuery: workspace.CalendarQuery{From: a.From, To: a.To, Timezone: a.Timezone, Project: a.ProjectID, Domain: a.Domain, Member: a.MemberID, Agent: a.Agent, Model: a.Model}, Metric: a.Metric, GroupBy: a.GroupBy, Group: a.Group, Offset: a.Offset, Revision: a.Revision})
		q := url.Values{"from": {a.From}, "to": {a.To}, "timezone": {a.Timezone}, "filters": {"1"}, "project": {a.ProjectID}, "domain": {a.Domain}, "member": {a.MemberID}, "metric": {a.Metric}, "group_by": {a.GroupBy}, "group": {a.Group}, "agent": {a.Agent}, "model": {a.Model}}
		filters := a.filters()
		filters["agent"], filters["model"] = a.Agent, a.Model
		return statisticsPage{v, filters}, nil, []Link{{"Statistics", "/statistics?" + q.Encode()}}, e
	case "read_context_tree":
		xs, e := s.Workspace.ContextTree(ctx, p, workspace.ContextFilter{Project: a.ProjectID, Domain: a.Domain, Member: a.MemberID})
		if e != nil {
			return nil, nil, nil, e
		}
		start := a.Offset
		if start < 0 {
			start = 0
		}
		if start > len(xs) {
			start = len(xs)
		}
		end := start + 50
		if end > len(xs) {
			end = len(xs)
		}
		return map[string]any{"applied_filters": a.filters(), "items": xs[start:end], "total": len(xs), "next_offset": end, "has_more": end < len(xs), "content_included": false}, nil, nil, nil
	case "find_context":
		state := a.ContextState
		if state == "" {
			state = "active"
		}
		if state != "active" && state != "pending" {
			return nil, nil, nil, invalid("Context search state must be active or pending")
		}
		xs, total, e := s.Workspace.Contexts(ctx, p, workspace.ContextFilter{Q: a.Q, Project: a.ProjectID, Domain: a.Domain, Member: a.MemberID, State: state, Offset: a.Offset, Limit: 5})
		out := []workspace.ContextEntry{}
		for _, x := range xs {
			if state == "active" && (x.NeedsReview || x.ValidFrom != "" && x.ValidFrom > time.Now().UTC().Format("2006-01-02")) {
				continue
			}
			x.History = nil
			if len(x.Sources) > 5 {
				x.Sources = x.Sources[:5]
			}
			if len([]rune(x.Body)) > 1200 {
				x.Body = string([]rune(x.Body)[:1200]) + "…"
			}
			for i := range x.Sources {
				if len([]rune(x.Sources[i].Quote)) > 300 {
					x.Sources[i].Quote = string([]rune(x.Sources[i].Quote)[:300]) + "…"
				}
			}
			out = append(out, x)
			links = append(links, Link{x.Title, "/context?context=" + url.QueryEscape(x.ID)})
		}
		return map[string]any{"applied_filters": a.filters(), "items": out, "total_candidates": total, "next_offset": a.Offset + len(xs), "has_more": a.Offset+len(xs) < total, "excerpted": true, "conflicts_require_human_review": true}, nil, links, e
	case "read_context":
		x, e := s.Workspace.GetContext(ctx, p, a.ContextID)
		x.History = nil
		excerpted := false
		text := []rune(x.Body)
		start := a.Offset
		if start < 0 {
			start = 0
		}
		if start > len(text) {
			start = len(text)
		}
		end := start + 4000
		if end > len(text) {
			end = len(text)
		}
		x.Body = string(text[start:end])
		excerpted = start > 0 || end < len(text)
		for i := range x.Sources {
			if len([]rune(x.Sources[i].Quote)) > 500 {
				x.Sources[i].Quote = string([]rune(x.Sources[i].Quote)[:500]) + "…"
				excerpted = true
			}
		}
		return map[string]any{"entry": x, "excerpted": excerpted, "body_offset": start, "body_total": len(text), "next_offset": end, "has_more": end < len(text)}, nil, []Link{{x.Title, "/context?context=" + url.QueryEscape(x.ID)}}, e
	case "read_delegations":
		xs, e := s.Workspace.Delegations(ctx, p)
		filtered := []workspace.Delegation{}
		for _, d := range xs {
			if a.ProjectID != "" && d.ProjectID != a.ProjectID && d.TaskProjectID != a.ProjectID || a.TodoID != "" && d.TodoID != a.TodoID {
				continue
			}
			d.History = nil
			filtered = append(filtered, d)
		}
		start, end := window(a.Offset, len(filtered))
		return map[string]any{"items": filtered[start:end], "total": len(filtered), "next_offset": end, "has_more": end < len(filtered), "does_not_dispatch_agents": true}, nil, nil, e
	case "read_workspace":
		m, e := s.Identity.Metadata(ctx, p)
		if e != nil {
			return nil, nil, nil, e
		}
		catalog, e := s.Workspace.Catalog(ctx, p)
		if e != nil {
			return nil, nil, nil, e
		}
		board, e := s.Workspace.TodoBoard(ctx, p)
		// TodoBoard returns column definitions without computing task_count.
		columns := make([]map[string]any, 0, len(board.Columns))
		for _, col := range board.Columns {
			columns = append(columns, map[string]any{"id": col.ID, "name": col.Name, "done": col.Done, "archived": col.Archived, "revision": col.Revision})
		}
		return map[string]any{"metadata": m, "catalog": catalog, "columns": columns, "board_revision": board.Revision, "default_done_id": board.DefaultDoneID}, nil, nil, e
	case "find_todos":
		xs, e := s.Workspace.Todos(ctx, p)
		if e != nil {
			return nil, nil, nil, e
		}
		out := []workspace.Todo{}
		for _, x := range xs {
			if !x.Archived && (a.Domain == "" || has(x.Domains, a.Domain)) && (a.MemberID == "" || x.AssigneeID == a.MemberID) && (a.ProjectID == "" || x.ProjectID == a.ProjectID) && (a.Q == "" || strings.Contains(strings.ToLower(x.Title+" "+x.Body), strings.ToLower(a.Q))) {
				x.History = nil
				x.Comments = nil
				out = append(out, x)
			}
		}
		start, end := sourceWindow(a.Offset, out)
		for _, x := range out[start:end] {
			links = append(links, Link{x.Title, "/todo?todo=" + url.QueryEscape(x.ID)})
		}
		return map[string]any{"applied_filters": a.filters(), "items": out[start:end], "total": len(out), "next_offset": end, "has_more": end < len(out)}, nil, links, nil
	case "find_reports":
		xs, e := s.Repo.List(ctx, p.TeamID)
		if e != nil {
			return nil, nil, nil, e
		}
		out := []store.Report{}
		for _, x := range xs {
			if (a.Domain == "" || x.Domain == a.Domain || has(x.Domains, a.Domain)) && (a.MemberID == "" || x.AuthorID == a.MemberID) && (a.ProjectID == "" || x.ProjectID == a.ProjectID) && (a.Q == "" || strings.Contains(strings.ToLower(x.Title+" "+x.Body), strings.ToLower(a.Q))) {
				x.Comments = nil
				out = append(out, x)
			}
		}
		sort.SliceStable(out, func(i, j int) bool { return out[i].CreatedAt.After(out[j].CreatedAt) })
		start, end := sourceWindow(a.Offset, out)
		for _, x := range out[start:end] {
			links = append(links, Link{x.Title, "/?report=" + url.QueryEscape(x.ID)})
		}
		return map[string]any{"applied_filters": a.filters(), "items": out[start:end], "total": len(out), "next_offset": end, "has_more": end < len(out)}, nil, links, nil
	case "read_handoff":
		v, e := s.Workspace.Handoff(ctx, p, s.Repo, a.ProjectID, a.TodoID)
		if e != nil {
			return nil, nil, nil, e
		}
		for _, l := range v["sources"].([]store.Link) {
			links = append(links, Link{Title: l.Title, URL: l.URL})
		}
		return v, nil, links, nil
	case "read_changes":
		v, e := s.Workspace.AgentChanges(ctx, p, a.ProjectID, a.Cursor, 30)
		return v, nil, nil, e
	case "read_calendar":
		q, e := workspace.ParseCalendarQuery(url.Values{"from": {a.From}, "to": {a.To}, "timezone": {a.Timezone}, "project": {a.ProjectID}, "cursor": {a.Cursor}, "revision": {a.Revision}, "domain": {a.Domain}, "member": {a.MemberID}, "limit": {"30"}})
		if e != nil {
			return nil, nil, nil, e
		}
		v, e := s.Workspace.CalendarSchedule(ctx, p, q)
		params := url.Values{"mode": {"schedule"}, "date": {q.From}, "timezone": {q.Timezone}, "filters": {"1"}, "project": {q.Project}, "domain": {q.Domain}, "member": {q.Member}}
		links = append(links, Link{"Calendar", "/calendar?" + params.Encode()})
		return map[string]any{
			"applied_filters": a.filters(), "from": q.From, "to": q.To, "timezone": q.Timezone,
			"items": v.Items, "total": v.Total, "capabilities": v.Capabilities,
			"revision": v.Revision, "next_cursor": v.NextCursor, "has_more": v.NextCursor != "",
		}, nil, links, e
	case "read_calendar_event":
		v, e := s.Workspace.GetCalendarEvent(ctx, p, a.EventID)
		return v, nil, []Link{{v.Title, "/calendar?event=" + url.QueryEscape(a.EventID)}}, e
	case "read_todo":
		t, e := s.Workspace.GetTodo(ctx, p, a.TodoID)
		if e != nil {
			return nil, nil, nil, e
		}
		truncated := len(t.Comments) > 10 || len(t.History) > 10
		if len(t.Comments) > 10 {
			t.Comments = t.Comments[len(t.Comments)-10:]
		}
		if len(t.History) > 10 {
			t.History = t.History[len(t.History)-10:]
		}
		return map[string]any{"task": t, "discussion_truncated": truncated}, nil, []Link{{t.Title, "/todo?todo=" + url.QueryEscape(t.ID)}}, nil
	case "read_report":
		r, e := s.Repo.Get(ctx, p.TeamID, a.ReportID)
		if e != nil {
			return nil, nil, nil, e
		}
		r.TodoIDs, e = s.Workspace.ReportTodoIDs(ctx, p, r.ID)
		if e != nil {
			return nil, nil, nil, e
		}
		truncated := len(r.Comments) > 10
		if truncated {
			r.Comments = r.Comments[len(r.Comments)-10:]
		}
		return map[string]any{"report": r, "discussion_truncated": truncated}, nil, []Link{{r.Title, "/?report=" + url.QueryEscape(r.ID)}}, nil
	case "propose_todo", "propose_schedule", "propose_report", "propose_task_change", "propose_context":
		if name == "propose_schedule" {
			a = ToolArgs{TodoID: a.TodoID, ExpectedRevision: a.ExpectedRevision, Schedule: a.Schedule, Repeat: a.Repeat}
			if a.Schedule != nil {
				// Models often echo the calendar query's timezone. Civil dates
				// have no zone. Keep mixed date/timestamp inputs invalid.
				v := *a.Schedule
				v.Kind = strings.TrimSpace(v.Kind)
				if v.Kind == "date-range" {
					v.StartDate = strings.TrimSpace(v.StartDate)
					v.EndDate = strings.TrimSpace(v.EndDate)
					v.Timezone = ""
				}
				a.Schedule = &v
			}
		}
		if name == "propose_task_change" {
			clean := ToolArgs{TodoID: a.TodoID, ExpectedRevision: a.ExpectedRevision, BoardRevision: a.BoardRevision, ChangeAction: a.ChangeAction}
			switch a.ChangeAction {
			case "move":
				clean.ColumnID = a.ColumnID
			case "assign":
				clean.AssigneeID = a.AssigneeID
			case "comment", "submit-review":
				clean.Body = a.Body
			}
			a = clean
		}
		if e := s.validateAction(ctx, p, name, a); e != nil {
			return nil, nil, nil, e
		}
		a.RepeatDates = nil
		if a.Repeat != nil && (name == "propose_todo" || name == "propose_schedule") {
			dates, e := a.Repeat.Dates(a.Schedule)
			if e != nil {
				return nil, nil, nil, e
			}
			a.RepeatDates = dates
		} else {
			a.Repeat = nil
		}
		title := a.Title
		if name == "propose_context" {
			a = ToolArgs{Knowledge: a.Knowledge, ContextID: a.ContextID, ExpectedRevision: a.ExpectedRevision, ProjectID: a.Knowledge.ProjectID}
			a.Knowledge.State = "pending"
			title = a.Knowledge.Title
		}
		a.ProjectName = ""
		a.ColumnName = ""
		a.OriginalSchedule = nil
		a.AssigneeName = ""
		a.OriginalAssigneeID = ""
		a.OriginalAssigneeName = ""
		a.OriginalColumnName = ""
		if name == "propose_task_change" && a.ChangeAction != "move" {
			a.ColumnID = ""
		}
		if name == "propose_schedule" || name == "propose_task_change" {
			t, e := s.Workspace.GetTodo(ctx, p, a.TodoID)
			if e != nil {
				return nil, nil, nil, e
			}
			if t.Revision != a.ExpectedRevision {
				return nil, nil, nil, conflict()
			}
			title = t.Title
			a.ProjectID = t.ProjectID
			a.OriginalSchedule = t.Schedule
			if name == "propose_task_change" {
				a.OriginalAssigneeID = t.AssigneeID
				board, e := s.Workspace.TodoBoard(ctx, p)
				if e != nil {
					return nil, nil, nil, e
				}
				for _, col := range board.Columns {
					if col.ID == t.ColumnID {
						a.OriginalColumnName = col.Name
					}
					if col.ID == a.ColumnID {
						a.ColumnName = col.Name
					}
				}
				if a.ChangeAction == "complete" {
					for _, col := range board.Columns {
						if col.ID == board.DefaultDoneID {
							a.ColumnName = col.Name
						}
					}
				}
				if a.ChangeAction == "reopen" {
					for _, col := range board.Columns {
						if col.ID == t.PreviousColumnID && !col.Done && !col.Archived {
							a.ColumnName = col.Name
						}
					}
					if a.ColumnName == "" {
						for _, col := range board.Columns {
							if !col.Done && !col.Archived {
								a.ColumnName = col.Name
								break
							}
						}
					}
				}
				if a.ChangeAction == "assign" {
					m, e := s.Identity.Metadata(ctx, p)
					if e != nil {
						return nil, nil, nil, e
					}
					for _, member := range m["members"].([]store.Member) {
						if member.ID == a.OriginalAssigneeID {
							a.OriginalAssigneeName = member.Name
						}
						if member.ID == a.AssigneeID {
							a.AssigneeName = member.Name
						}
					}
				}
			}
		}
		if a.ProjectID != "" {
			catalog, e := s.Workspace.Catalog(ctx, p)
			if e != nil {
				return nil, nil, nil, e
			}
			for _, c := range catalog {
				if c.Kind == "project" && c.ID == a.ProjectID {
					a.ProjectName = c.Name
				}
			}
		}
		if name == "propose_todo" {
			board, e := s.Workspace.TodoBoard(ctx, p)
			if e != nil {
				return nil, nil, nil, e
			}
			for _, c := range board.Columns {
				if c.ID == a.ColumnID {
					a.ColumnName = c.Name
				}
			}
		}
		b, _ := json.Marshal(a)
		action := &Action{ID: store.ID(), Kind: name, Title: title, Payload: b, State: "pending"}
		result := map[string]any{"action_id": action.ID, "state": "awaiting_user_confirmation", "not_executed": true}
		if name == "propose_schedule" {
			result["todo_id"], result["schedule"] = a.TodoID, a.Schedule
		}
		return result, action, nil, nil
	default:
		return nil, nil, nil, invalid("助手不支持此操作")
	}
}

const toolResultBytes = 60000

// Keep complete rows together. Leave space for the list envelope, and
// always advance by at least one available row. The outer check still
// rejects an individual object that cannot fit without truncation.
func sourceWindow[T any](offset int, items []T) (int, int) {
	start, end := window(offset, len(items))
	remaining := toolResultBytes - 2048
	for i := start; i < end; i++ {
		row, _ := json.Marshal(items[i])
		remaining -= len(row) + 1
		if remaining < 0 && i > start {
			return start, i
		}
	}
	return start, end
}

func window(offset, n int) (int, int) {
	if offset < 0 {
		offset = 0
	}
	if offset > n {
		offset = n
	}
	end := offset + 20
	if end > n {
		end = n
	}
	return offset, end
}

const (
	contextKindInvalid       = "Context 类型缺失或无效"
	contextVisibilityInvalid = "Context 可见范围缺失或无效"
	contextBodyTooLarge      = "Context 正文超过 20000 字节"
)

func (s *Service) validateAction(ctx context.Context, p identity.Principal, name string, a ToolArgs) error {
	if name == "propose_context" {
		k := a.Knowledge
		if k == nil {
			return invalid("Context 草稿无效")
		}
		k.Title, k.Body = strings.TrimSpace(k.Title), strings.TrimSpace(k.Body)
		if k.Title == "" || k.Body == "" || len(k.Title) > 500 || len(k.Sources) > 20 || len(k.Domains) > 20 {
			return invalid("Context 草稿无效")
		}
		if len(k.Body) > workspace.ContextBodyBytes {
			return invalid(contextBodyTooLarge)
		}
		if a.ContextID != "" {
			x, e := s.Workspace.GetContext(ctx, p, a.ContextID)
			if e != nil {
				return e
			}
			if x.Revision != a.ExpectedRevision {
				return conflict()
			}
			if x.CreatorID != p.UserID && (!admin(p) || x.Visibility == "personal") {
				return identity.Denied("无权维护此 Context")
			}
			// Context edits replace the entry. Missing classification fields in
			// a content draft must not detach it from its project or directory.
			if k.Kind == "" {
				k.Kind = x.Kind
			}
			if k.Visibility == "" {
				k.Visibility = x.Visibility
			}
			if k.ProjectID == "" {
				k.ProjectID = x.ProjectID
			}
			if len(k.Domains) == 0 {
				k.Domains = x.Domains
			}
			if k.ParentID == "" {
				k.ParentID = x.ParentID
			}
			if k.ValidFrom == "" {
				k.ValidFrom = x.ValidFrom
			}
			if k.ValidUntil == "" {
				k.ValidUntil = x.ValidUntil
			}
			if k.ReviewOn == "" {
				k.ReviewOn = x.ReviewOn
			}
		}
		// A new document has no trusted defaults. Give the model a chance
		// to fix the proposal before it becomes a confirmable action.
		if !workspace.ValidContextKind(k.Kind) {
			return invalid(contextKindInvalid)
		}
		if !workspace.ValidContextVisibility(k.Visibility) {
			return invalid(contextVisibilityInvalid)
		}
		return nil
	}

	if name == "propose_task_change" {
		t, e := s.Workspace.GetTodo(ctx, p, a.TodoID)
		if e != nil {
			return e
		}
		if t.Archived || t.Revision != a.ExpectedRevision {
			return conflict()
		}
		if a.ChangeAction != "comment" && !admin(p) && t.CreatorID != p.UserID && t.AssigneeID != p.UserID && !(has(t.AllowedActions, "move") && (a.ChangeAction == "move" || a.ChangeAction == "complete" || a.ChangeAction == "reopen")) {
			return identity.Denied("无权修改此任务")
		}
		switch a.ChangeAction {
		case "move", "complete", "reopen":
			b, e := s.Workspace.TodoBoard(ctx, p)
			if e != nil {
				return e
			}
			if b.Revision != a.BoardRevision {
				return conflict()
			}
			if t.Review != nil && t.Review.State != "approved" {
				for _, col := range b.Columns {
					if a.ChangeAction == "complete" || (a.ChangeAction == "move" && col.ID == a.ColumnID && col.Done) {
						return invalid("此任务需要先提交验收，由指定验收人通过")
					}
				}
			}

			if a.ChangeAction == "move" {
				valid := false
				for _, c := range b.Columns {
					if c.ID == a.ColumnID && !c.Archived {
						valid = true
					}
				}
				if !valid {
					return invalid("请选择有效任务列")
				}
			}
		case "submit-review":
			if t.Review == nil || t.CompletedAt != nil || t.Review.State == "pending" || strings.TrimSpace(a.Body) == "" || len(a.Body) > 12000 {
				return invalid("请配置验收并提供交付依据，不能重复提交")
			}
		case "withdraw-review":
			if t.Review == nil || t.Review.State != "pending" {
				return invalid("任务未在验收中")
			}
		case "comment":
			if strings.TrimSpace(a.Body) == "" || len(a.Body) > 10000 {
				return invalid("评论内容无效")
			}
		case "assign":
			if a.AssigneeID != "" {
				var valid bool
				e = s.Pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM memberships WHERE team_id=$1 AND user_id=$2)`, p.TeamID, a.AssigneeID).Scan(&valid)
				if e != nil {
					return e
				}
				if !valid {
					return invalid("负责人不是当前团队成员")
				}
			}
		default:
			return invalid("不支持此任务操作")
		}
		return nil
	}
	if name == "propose_schedule" {
		if a.Schedule == nil {
			return invalid("请提供 schedule 对象，kind 为 date-range 或 time-range")
		}
		if e := a.Schedule.Validate(false); e != nil {
			switch a.Schedule.Kind {
			case "date-range":
				return invalid("全天排期只填 kind、start_date 和 end_date（YYYY-MM-DD）。结束日包含在内，不能早于开始日，单日请填写相同日期。请保留用户指定的天数。")
			case "time-range":
				return invalid("分时排期只填 kind、start_at 和 end_at（含时区偏移的 RFC3339 时间）及 timezone（IANA 时区名），结束时刻必须晚于开始时刻。")
			}
			return e
		}
		t, e := s.Workspace.GetTodo(ctx, p, a.TodoID)
		if e != nil {
			return e
		}
		if t.Archived || t.Revision != a.ExpectedRevision {
			return conflict()
		}
		if !admin(p) && t.CreatorID != p.UserID && t.AssigneeID != p.UserID && !has(t.AllowedActions, "schedule") {
			return identity.Denied("无权修改此任务")
		}
		if a.Repeat != nil && (t.CompletedAt != nil || (!admin(p) && t.CreatorID != p.UserID && t.AssigneeID != p.UserID)) {
			return invalid("请选择可编辑的未完成任务")
		}
		if t.Review != nil && t.Review.State == "approved" {
			return invalid("请先重新打开任务，再修改已验收内容")
		}
		return nil
	}
	if strings.TrimSpace(a.Title) == "" || len(a.Title) > 300 || len(a.Body) > 12000 {
		return invalid("草稿标题或内容无效")
	}
	if a.ProjectID != "" {
		catalog, e := s.Workspace.Catalog(ctx, p)
		if e != nil {
			return e
		}
		found := false
		for _, c := range catalog {
			if c.ID == a.ProjectID && c.Kind == "project" && (c.State == "active" || c.State == "pending") {
				found = true
			}
		}
		if !found {
			return invalid("项目不可用")
		}
	}
	if name == "propose_todo" {
		if e := a.Schedule.Validate(false); e != nil {
			return e
		}
		b, e := s.Workspace.TodoBoard(ctx, p)
		if e != nil {
			return e
		}
		for _, c := range b.Columns {
			if c.ID == a.ColumnID && !c.Archived && !c.Done {
				return nil
			}
		}
		return invalid("请选择未完成的任务列")
	}
	if len(a.TodoIDs) > 20 {
		return invalid("关联数量过多")
	}
	for _, id := range a.TodoIDs {
		if _, e := s.Workspace.GetTodo(ctx, p, id); e != nil {
			return e
		}
	}
	return nil
}
func (s *Service) execute(ctx context.Context, p identity.Principal, id, kind string, a ToolArgs, peers []workspace.AssistantMove) (any, error) {
	p.SourceAgent = "CoFlow Assistant"
	if kind == "propose_milestone" {
		if a.Milestone == nil {
			return nil, invalid("请填写里程碑信息")
		}
		a.Milestone.AvoidDuplicate = a.OrganizedMilestone
		view, err := s.Workspace.ChangeMilestone(ctx, p, "assistant:"+id, *a.Milestone, false)
		if (a.Milestone.Action == "checkin" || a.Milestone.Action == "collect") && errors.Is(err, store.ErrNotFound) {
			return nil, invalid("请核对里程碑和同项目来源简报")
		}
		return view, err
	}
	if kind != "propose_schedule" && kind != "propose_task_change" && kind != "propose_context" {
		if e := s.validateAction(ctx, p, kind, a); e != nil {
			return nil, e
		}
	}
	switch kind {
	case "propose_context":
		v := *a.Knowledge
		v.State = "pending"
		if !strings.HasPrefix(v.SourceID, "auto-context:") {
			v.SourceID = "assistant:" + id
		}
		return s.Workspace.ChangeContext(ctx, p, a.ContextID, workspace.ContextInput{ContextEntry: v, ExpectedRevision: a.ExpectedRevision, OperationID: "assistant:" + id})
	case "propose_task_change":
		// Existing Todo service owns revision, board revision, permissions and replay.
		// Do not pre-check revisions here: a committed write must still replay after a lost response.
		var in workspace.TodoInput
		v := map[string]any{"action": a.ChangeAction, "expected_revision": a.ExpectedRevision, "operation_id": "assistant:" + id}
		switch a.ChangeAction {
		case "assign":
			v["action"] = "edit"
			v["assignee_id"] = a.AssigneeID
		case "comment", "submit-review":
			v["body"] = a.Body
		case "withdraw-review":
		case "move", "complete", "reopen":
			move := taskMove(id, a)
			return s.Workspace.ChangeTodoFromAssistant(ctx, p, move.TodoID, move.Input, peers...)
		default:
			return nil, invalid("不支持此任务操作")
		}
		raw, _ := json.Marshal(v)
		if e := json.Unmarshal(raw, &in); e != nil {
			return nil, e
		}
		return s.Workspace.ChangeTodoFromAssistant(ctx, p, a.TodoID, in)
	case "propose_todo":
		return s.Workspace.ChangeTodo(ctx, p, "", workspace.TodoInput{Repeat: a.Repeat, Todo: workspace.Todo{Schedule: a.Schedule, Title: a.Title, Body: a.Body, ColumnID: a.ColumnID, ProjectID: a.ProjectID, SourceID: "assistant:" + id, Agent: "CoFlow Assistant"}, OperationID: "assistant:" + id})
	case "propose_schedule":
		// Let the existing service apply object ownership, revision, schedule validation and history atomically.
		var in workspace.TodoInput
		payload := map[string]any{"action": "edit", "schedule": a.Schedule, "expected_revision": a.ExpectedRevision, "operation_id": "assistant:" + id}
		if a.Repeat != nil {
			payload["repeat"] = a.Repeat
		}
		b, _ := json.Marshal(payload)
		if e := json.Unmarshal(b, &in); e != nil {
			return nil, e
		}
		return s.Workspace.ChangeTodoFromAssistant(ctx, p, a.TodoID, in)
	case "propose_report":
		if !p.Can("reports:write") {
			return nil, identity.Denied("需要 reports:write 权限")
		}
		now := time.Now().UTC()
		r := store.Report{ID: store.ID(), SourceID: "assistant:" + id, TeamID: p.TeamID, AuthorID: p.UserID, Title: a.Title, Body: a.Body, ProjectID: a.ProjectID, TodoIDs: a.TodoIDs, Status: "progress", Agent: "CoFlow Assistant", CreatedAt: now, UpdatedAt: now}
		return s.Workspace.SaveReport(ctx, p, r)
	}
	return nil, invalid("助手不支持此操作")
}

func has(xs []string, value string) bool {
	for _, v := range xs {
		if v == value {
			return true
		}
	}
	return false
}
