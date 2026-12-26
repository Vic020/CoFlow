package workspace

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"sort"
	"strings"
	"time"

	"coflow/api/internal/identity"
	"coflow/api/internal/store"
	"github.com/jackc/pgx/v5"
)

// Milestones bind individual work items and evidence. Todo remains the sole owner of
// task dates, assignments, review and completion (also after manual edits).
type MilestoneSpec struct {
	Title     string   `json:"title"`
	Kind      string   `json:"kind"`
	Project   string   `json:"project_id"`
	Owner     string   `json:"assignee_id"`
	Domain    string   `json:"domain"`
	Start     string   `json:"start"`
	End       string   `json:"end"`
	Version   string   `json:"version"`
	Notes     string   `json:"changelog"`
	Metric    string   `json:"metric"`
	Unit      string   `json:"unit"`
	Baseline  float64  `json:"baseline"`
	Target    float64  `json:"target"`
	Aggregate string   `json:"aggregate"`
	Todos     []string `json:"todo_ids"`
	Events    []string `json:"event_ids"`
	Reports   []string `json:"report_ids"`
	Contexts  []string `json:"context_ids"`
}
type MilestoneStep struct {
	Title  string `json:"title"`
	Offset int    `json:"offset"`
	Owner  string `json:"assignee_id"`
}
type MilestonePlan struct {
	Dates []string        `json:"dates"`
	Steps []MilestoneStep `json:"steps"`
}
type MilestonePeriod struct {
	Original string          `json:"original"`
	Date     string          `json:"date"`
	Skipped  bool            `json:"skipped"`
	Tasks    []string        `json:"tasks"`
	Steps    []MilestoneStep `json:"steps"`
}
type MilestonePoint struct {
	Todo   string   `json:"todo_id,omitempty"`
	Date   string   `json:"date"`
	Value  *float64 `json:"value"`
	Report string   `json:"report_id"`
	Note   string   `json:"note"`
}
type MilestoneHistory struct {
	Actor  string          `json:"actor"`
	At     time.Time       `json:"at"`
	Agent  string          `json:"agent,omitempty"`
	Change MilestoneChange `json:"change"`
}
type Milestone struct {
	MilestoneSpec
	ID       string             `json:"id"`
	Creator  string             `json:"creator_id"`
	Status   string             `json:"status"`
	Revision int                `json:"revision"`
	Periods  []MilestonePeriod  `json:"periods"`
	History  []MilestoneHistory `json:"history"`
}
type MilestoneChange struct {
	// The organizer checks again under the write lock in case another
	// user confirmed a matching milestone after the AI preview.
	AvoidDuplicate bool              `json:"-"`
	Binding        *MilestoneBinding `json:"binding,omitempty"`
	EditBindings   bool              `json:"edit_bindings,omitempty"`
	ID             string            `json:"id,omitempty"`
	Action         string            `json:"action"`
	Revision       int               `json:"expected_revision,omitempty"`
	Spec           *MilestoneSpec    `json:"spec,omitempty"`
	Plan           *MilestonePlan    `json:"plan,omitempty"`
	Point          *MilestonePoint   `json:"point,omitempty"`
	Points         []MilestonePoint  `json:"points,omitempty"`
	ReportIDs      []string          `json:"report_ids,omitempty"`
	Original       string            `json:"original,omitempty"`
	Date           string            `json:"date,omitempty"`
	Future         bool              `json:"future,omitempty"`
	Revisions      map[string]int    `json:"task_revisions,omitempty"`
}

const MaxMilestonePoints = 120

func (s MilestoneSpec) SameGoal(other MilestoneSpec) bool {
	if s.Project != other.Project || s.Start != other.Start || s.End != other.End {
		return false
	}
	same := func(a, b string) bool {
		return strings.TrimSpace(a) != "" && strings.EqualFold(strings.TrimSpace(a), strings.TrimSpace(b))
	}
	return same(s.Title, other.Title) || same(s.Metric, other.Metric)
}

func (c MilestoneChange) Observations() []MilestonePoint {
	if c.Point != nil {
		return []MilestonePoint{*c.Point}
	}
	return c.Points
}

// Old single check-ins and batches share one chronological audit trail.
func (m *Milestone) observations(yield func(MilestonePoint) bool) {
	for _, h := range m.History {
		for _, pt := range h.Change.Observations() {
			if !yield(pt) {
				return
			}
		}
	}
}

type MilestoneRef struct {
	Recurrence *TodoOccurrence `json:"recurrence,omitempty"`
	ID         string          `json:"id"`
	Title      string          `json:"title"`
	Revision   int             `json:"revision,omitempty"`
	Schedule   *Schedule       `json:"schedule,omitempty"`
	Due        string          `json:"due_date,omitempty"`
	Done       bool            `json:"done,omitempty"`
	Archived   bool            `json:"archived,omitempty"`
	Owner      string          `json:"assignee_id,omitempty"`
	Date       string          `json:"date,omitempty"`
}
type MilestoneSources struct {
	Omitted  []string       `json:"omitted_scopes,omitempty"`
	Todos    []MilestoneRef `json:"todos"`
	Events   []MilestoneRef `json:"events"`
	Reports  []MilestoneRef `json:"reports"`
	Contexts []MilestoneRef `json:"contexts"`
}
type MilestoneView struct {
	Milestone
	MilestoneSources
	Current  float64          `json:"current"`
	Points   []MilestonePoint `json:"points"`
	Editable bool             `json:"editable"`
}

func msDay(d string) (time.Time, error) {
	t, e := time.Parse("2006-01-02", d)
	if e != nil || t.Year() < 1 {
		return t, identity.Invalid("日期范围无效")
	}
	return t, nil
}
func msShift(d string, offset int) string {
	t, _ := msDay(d)
	return t.AddDate(0, 0, offset).Format("2006-01-02")
}
func msSchedule(d string, offset int) *Schedule {
	v := msShift(d, offset)
	return &Schedule{Kind: "date-range", StartDate: v, EndDate: v}
}
func msTask(t *Todo) MilestoneRef {
	return MilestoneRef{ID: t.ID, Title: t.Title, Recurrence: t.Recurrence, Schedule: t.Schedule, Revision: t.Revision, Owner: t.AssigneeID, Due: t.DueDate, Done: t.CompletedAt != nil, Archived: t.Archived}
}
func (m Milestone) label() string {
	if m.Version != "" {
		return m.Version + " · " + m.Title
	}
	return m.Title
}
func (m Milestone) domains() []string {
	if m.Domain != "" {
		return []string{m.Domain}
	}
	return []string{}
}
func (m Milestone) editable(p identity.Principal) bool {
	return todoAdmin(p) || p.UserID == m.Creator || p.UserID == m.Owner
}
func (m Milestone) taskIDs() []string {
	ids := append([]string{}, m.Todos...)
	for _, period := range m.Periods {
		ids = append(ids, period.Tasks...)
	}
	return ids
}

// Resolve titles only from current team sources. Never copy report bodies,
// private knowledge or historical task snapshots into a shared milestone.
func msSources(ctx context.Context, tx pgx.Tx, b *TodoBoard, p identity.Principal, project string, m *Milestone) (MilestoneSources, error) {
	team := p.TeamID
	out := MilestoneSources{Todos: []MilestoneRef{}, Events: []MilestoneRef{}, Reports: []MilestoneRef{}, Contexts: []MilestoneRef{}}
	all := m == nil
	var tasks, events, reports, docs []string
	if !all {
		tasks = m.taskIDs()
		events = m.Events
		docs = m.Contexts
		reports = append([]string{}, m.Reports...)
		for pt := range m.observations {
			if pt.Report != "" {
				reports = append(reports, pt.Report)
			}
		}
	}
	for i := range b.Tasks {
		t := &b.Tasks[i]
		if t.ProjectID == project && (all && !t.Archived || !all && stringIn(tasks, t.ID)) {
			out.Todos = append(out.Todos, msTask(t))
			if !all && p.Can("todos:read") {
				reports = append(reports, t.ReportIDs...)
			}
		}
	}
	for _, doc := range b.Contexts {
		if doc.Visibility == "team" && doc.ProjectID == project && doc.State != "archived" && (all || stringIn(docs, doc.ID)) {
			out.Contexts = append(out.Contexts, MilestoneRef{ID: doc.ID, Title: doc.Title, Revision: doc.Revision})
		}
	}
	if !all && len(events) == 0 && len(reports) == 0 {
		return out, nil
	}
	if tx == nil {
		for _, ev := range b.CalendarEvents {
			ev.follow(b)
			if ev.FollowPaused {
				ev.Schedule = nil
			}
			if ev.ProjectID == project && !ev.Archived && (all || stringIn(events, ev.ID)) {
				out.Events = append(out.Events, MilestoneRef{ID: ev.ID, Title: ev.Title, Schedule: ev.Schedule})
			}
		}
		return out, nil
	}
	rows, e := tx.Query(ctx, `SELECT id,document->>'title',document->'schedule',COALESCE(document->>'follow_todo_id',''),document->>'kind' FROM calendar_events WHERE team_id=$1 AND document->>'project_id'=$2 AND NOT (document->>'archived')::boolean AND ($3 OR id=ANY($4::text[])) ORDER BY start_date DESC`, team, project, all, events)
	if e != nil {
		return out, e
	}
	for rows.Next() {
		var r MilestoneRef
		ev := CalendarEvent{ProjectID: project}
		if e = rows.Scan(&r.ID, &r.Title, &r.Schedule, &ev.FollowTodo, &ev.Kind); e != nil {
			rows.Close()
			return out, e
		}
		if ev.FollowTodo != "" && p.Can("todos:read") {
			ev.follow(b)
			r.Schedule = ev.Schedule
		}
		out.Events = append(out.Events, r)
	}
	if e = rows.Err(); e != nil {
		return out, e
	}
	rows, e = tx.Query(ctx, `SELECT id,title,created_at FROM reports WHERE team_id=$1 AND project_id=$2 AND deleted_at IS NULL AND ($3 OR id=ANY($4::text[])) ORDER BY created_at DESC,id LIMIT CASE WHEN $3 THEN 200 ELSE NULL END`, team, project, all, reports)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var r MilestoneRef
		var at time.Time
		if e = rows.Scan(&r.ID, &r.Title, &at); e != nil {
			return out, e
		}
		r.Date = at.UTC().Format(time.RFC3339)
		out.Reports = append(out.Reports, r)
	}
	return out, rows.Err()
}
func (s *Service) MilestoneOptions(ctx context.Context, p identity.Principal, project string) (out MilestoneSources, err error) {
	if !milestoneAccess(p) {
		return out, identity.Denied("需要里程碑读取权限")
	}
	if project == "" {
		return out, identity.Invalid("请选择有效项目")
	}
	err = s.todoTransaction(ctx, p, func(tx pgx.Tx, b *TodoBoard) error {
		out, err = msSources(ctx, tx, b, p, project, nil)
		out.restrict(p)
		return err
	})
	return
}

// Look up backlinks without materializing the full milestone history or
// fetching every report and event in the project for an individual dialog.
func (s *Service) MilestoneLinks(ctx context.Context, p identity.Principal, project, kind, id string) ([]MilestoneRef, error) {
	if !milestoneAccess(p) {
		return nil, identity.Denied("需要里程碑读取权限")
	}
	if project == "" || id == "" || milestoneSourceScope(kind) == "" {
		return nil, identity.Invalid("里程碑操作无效")
	}
	if !p.Can(milestoneSourceScope(kind)) {
		return nil, identity.Denied("凭证没有此操作权限")
	}
	out := []MilestoneRef{}
	err := s.todoTransaction(ctx, p, func(tx pgx.Tx, b *TodoBoard) error {
		if p.Kind == "token" {
			// Restrict backlinks to live, readable sources in this project.
			probe := Milestone{}
			*probe.MilestoneSpec.links(kind) = []string{id}
			refs, e := msSources(ctx, tx, b, p, project, &probe)
			if e != nil {
				return e
			}
			if !msIncludes(*refs.byKind(kind), id) {
				return nil
			}
		}
		for _, m := range b.Milestones {
			if m.Project != project {
				continue
			}
			linked := false
			switch kind {
			case "todo":
				linked = stringIn(m.taskIDs(), id)
			case "context":
				linked = stringIn(m.Contexts, id)
			case "event":
				linked = stringIn(m.Events, id)
			case "report":
				linked = stringIn(m.Reports, id)
				for pt := range m.observations {
					if pt.Report == id {
						linked = true
						break
					}
				}
				if !linked && p.Can("todos:read") {
					for _, tid := range m.taskIDs() {
						if task := b.task(tid); task != nil && task.ProjectID == project && stringIn(task.ReportIDs, id) {
							linked = true
							break
						}
					}
				}
			}
			if linked {
				out = append(out, MilestoneRef{ID: m.ID, Title: m.label()})
			}
		}
		return nil
	})
	return out, err
}

func msIncludes(list []MilestoneRef, id string) bool {
	for _, v := range list {
		if v.ID == id {
			return true
		}
	}
	return false
}

// A one-off batch (e.g. five launch tasks) has no repeating anchor.
// Read old records as regular links. Keep the original creation history and
// persist the links only on an explicit edit from a client that saw them.
func (m Milestone) singleBatch() bool {
	return len(m.Periods) == 1 && !m.Periods[0].Skipped && len(m.Todos)+len(m.Periods[0].Tasks) <= 200
}
func msView(ctx context.Context, tx pgx.Tx, b *TodoBoard, p identity.Principal, m Milestone) (MilestoneView, error) {
	if m.singleBatch() {
		m.Todos = m.taskIDs()
		m.Periods = []MilestonePeriod{}
	}
	refs, e := msSources(ctx, tx, b, p, m.Project, &m)
	if e != nil {
		return MilestoneView{}, e
	}
	v := MilestoneView{Milestone: m, MilestoneSources: refs, Current: m.Baseline, Points: []MilestonePoint{}, Editable: m.editable(p)}
	for pt := range m.observations {
		if pt.Report == "" || msIncludes(refs.Reports, pt.Report) {
			v.Points = append(v.Points, pt)
		}
	}
	sort.SliceStable(v.Points, func(i, j int) bool { return v.Points[i].Date < v.Points[j].Date })
	for _, pt := range v.Points {
		if pt.Value != nil {
			if m.Aggregate == "sum" {
				v.Current += *pt.Value
			} else {
				v.Current = *pt.Value
			}
		}
	}
	v.restrict(p)
	return v, nil
}
func (s *Service) Milestones(ctx context.Context, p identity.Principal, project, id string) ([]MilestoneView, error) {
	out := []MilestoneView{}
	if !milestoneAccess(p) {
		return nil, identity.Denied("需要里程碑读取权限")
	}
	err := s.todoTransaction(ctx, p, func(tx pgx.Tx, b *TodoBoard) error {
		for j := len(b.Milestones) - 1; j >= 0; j-- {
			m := b.Milestones[j]
			if project != "" && m.Project != project || id != "" && id != m.ID {
				continue
			}
			v, e := msView(ctx, tx, b, p, m)
			if e != nil {
				return e
			}
			out = append(out, v)
		}
		if id != "" && len(out) == 0 {
			return store.ErrNotFound
		}
		return nil
	})
	return out, err
}
func validateMilestone(ctx context.Context, tx pgx.Tx, b *TodoBoard, p identity.Principal, m *Milestone) error {
	m.Title = strings.TrimSpace(m.Title)
	m.Version = strings.TrimSpace(m.Version)
	m.Metric = strings.TrimSpace(m.Metric)
	if m.Title == "" || len(m.Title) > 300 || len(m.Version) > 64 || len(m.Notes) > 20000 || len(m.Metric) > 150 || len(m.Unit) > 40 || m.Project == "" || m.Start > m.End {
		return identity.Invalid("请检查里程碑名称、项目和日期")
	}
	if _, e := msDay(m.Start); e != nil {
		return e
	}
	if _, e := msDay(m.End); e != nil {
		return e
	}
	for _, period := range m.Periods {
		if period.Date < m.Start || period.Date > m.End {
			return identity.Invalid("已有期次超出计划日期，请先改期")
		}
	}
	for pt := range m.observations {
		if pt.Date < m.Start || pt.Date > m.End {
			return identity.Invalid("已有进展超出计划日期")
		}
	}
	switch m.Kind {
	case "release":
		if m.Version == "" || m.Metric != "" {
			return identity.Invalid("请填写版本号")
		}
	case "goal", "campaign":
		if m.Metric == "" || m.Target == m.Baseline {
			return identity.Invalid("请填写指标和不同于基线的目标值")
		}
	default:
		return identity.Invalid("里程碑类型无效")
	}
	if m.Aggregate == "" {
		m.Aggregate = "latest"
	}
	if m.Aggregate != "sum" && m.Aggregate != "latest" {
		return identity.Invalid("指标计算方式无效")
	}
	if tx != nil {
		list, e := categories(ctx, tx, p.TeamID)
		if e != nil {
			return e
		}
		if c, ok := find(list, "project", m.Project, ""); !ok || c.State != "active" {
			return identity.Invalid("请选择有效项目")
		}
		if m.Domain != "" {
			if c, ok := find(list, "domain", "", m.Domain); !ok || c.State != "active" {
				return identity.Invalid("请选择有效领域")
			}
		}
		if m.Owner != "" {
			var ok bool
			if e = tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM memberships WHERE team_id=$1 AND user_id=$2)", p.TeamID, m.Owner).Scan(&ok); e != nil {
				return e
			}
			if !ok {
				return identity.Invalid("负责人不在当前团队")
			}
		}
	}
	for _, other := range b.Milestones {
		if other.ID != m.ID && other.Project == m.Project && m.Kind == "release" && other.Kind == "release" && strings.EqualFold(m.Version, other.Version) {
			return identity.Invalid("项目中已存在该版本号")
		}
	}
	refs, e := msSources(ctx, tx, b, p, m.Project, m)
	if e != nil {
		return e
	}
	for _, group := range []struct {
		ids  []string
		refs []MilestoneRef
	}{{m.Todos, refs.Todos}, {m.Events, refs.Events}, {m.Reports, refs.Reports}, {m.Contexts, refs.Contexts}} {
		seen := map[string]bool{}
		if len(group.ids) > 200 {
			return identity.Invalid("关联数量过多")
		}
		for _, id := range group.ids {
			if seen[id] || !msIncludes(group.refs, id) {
				return identity.Invalid("关联记录重复或不可用")
			}
			seen[id] = true
		}
	}
	for _, id := range m.Todos {
		if t := b.task(id); t == nil || t.ProjectID != m.Project {
			return identity.Invalid("请选择同项目任务")
		}
		for _, period := range m.Periods {
			if stringIn(period.Tasks, id) {
				return identity.Invalid("关联记录重复或不可用")
			}
		}
	}
	return nil
}

// Validate the entire change before appending one history entry and advancing
// the revision. A snapshot report may include several observation dates.
// Increments and non-numeric updates still consume their report only once.
func validateCheckin(ctx context.Context, tx pgx.Tx, b *TodoBoard, p identity.Principal, m *Milestone, c MilestoneChange) error {
	dates := map[string]bool{}
	byReport := map[string]map[string]bool{}
	index := func(pt MilestonePoint) {
		if pt.Value != nil {
			dates[pt.Date] = true
		}
		if pt.Report != "" {
			if byReport[pt.Report] == nil {
				byReport[pt.Report] = map[string]bool{}
			}
			byReport[pt.Report][pt.Date] = true
			if pt.Value == nil {
				byReport[pt.Report][""] = true
			}
		}
	}
	for pt := range m.observations {
		index(pt)
	}
	var reports []string
	for _, pt := range c.Observations() {
		if pt.Todo != "" {
			t := b.task(pt.Todo)
			if t == nil || t.Archived || t.ProjectID != m.Project || !stringIn(m.taskIDs(), pt.Todo) {
				return identity.Invalid("请选择里程碑关联的任务")
			}
		}
		if m.Metric == "" && pt.Value != nil {
			return identity.Invalid("里程碑操作无效")
		}
		if _, e := msDay(pt.Date); e != nil || pt.Date < m.Start || pt.Date > m.End || len(pt.Note) > 5000 || pt.Value == nil && strings.TrimSpace(pt.Note) == "" && pt.Report == "" {
			return identity.Invalid("请在计划日期内填写进展")
		}
		if c.Points != nil {
			if pt.Value == nil || pt.Report == "" {
				return identity.Invalid("批量补录的每条进展都需要实测值和来源简报")
			}
			if m.Aggregate == "latest" && dates[pt.Date] {
				return identity.Invalid("补录日期已有实测值，请核对后移除重复日期")
			}
		}
		if pt.Report != "" {
			if used := byReport[pt.Report]; used != nil && (m.Aggregate != "latest" || pt.Value == nil || used[""] || used[pt.Date]) {
				return identity.Invalid("这条简报已记入里程碑")
			}
			if !stringIn(reports, pt.Report) {
				reports = append(reports, pt.Report)
			}
		}
		index(pt)
	}
	if len(reports) > 0 {
		if tx == nil {
			return store.ErrNotFound
		}
		var found int
		if e := tx.QueryRow(ctx, "SELECT count(*) FROM reports WHERE team_id=$1 AND project_id=$2 AND id=ANY($3::text[]) AND deleted_at IS NULL", p.TeamID, m.Project, reports).Scan(&found); e != nil {
			return e
		}
		if found != len(reports) {
			return store.ErrNotFound
		}
	}
	return nil
}

var errPreview = errors.New("milestone preview rollback")

// Preview uses the exact transaction, including all object checks. Returning
// a sentinel rolls back the board, notifications and idempotency receipt.
func (s *Service) ChangeMilestone(ctx context.Context, p identity.Principal, op string, c MilestoneChange, preview bool) (MilestoneView, error) {
	var out MilestoneView
	if e := c.authorize(p); e != nil {
		return out, e
	}
	err := s.todoTransaction(ctx, p, func(tx pgx.Tx, b *TodoBoard) error {
		input := struct {
			Kind   string
			Change MilestoneChange
		}{"milestone", c}
		var id string
		if replay, e := replayTodo(b, p, op, input, &id); e != nil {
			return e
		} else if replay {
			if preview {
				return todoConflict()
			}
			for _, v := range b.Milestones {
				if v.ID == id {
					out, e = msView(ctx, tx, b, p, v)
					return e
				}
			}
			return store.ErrNotFound
		}
		var m *Milestone
		if c.Action == "create" {
			if c.ID != "" || c.Revision != 0 || c.Spec == nil {
				return identity.Invalid("请填写里程碑信息")
			}
			if c.AvoidDuplicate {
				for _, other := range b.Milestones {
					if c.Spec.SameGoal(other.MilestoneSpec) {
						return identity.Invalid("同一项目和日期已有相同目标，请收集已有里程碑的进展")
					}
				}
			}
			b.Milestones = append(b.Milestones, Milestone{ID: store.ID(), Creator: p.UserID, Status: "active", Periods: []MilestonePeriod{}})
			m = &b.Milestones[len(b.Milestones)-1]
		} else {
			for i := range b.Milestones {
				if b.Milestones[i].ID == c.ID {
					m = &b.Milestones[i]
					break
				}
			}
			if m == nil {
				return store.ErrNotFound
			}
			if !m.editable(p) {
				return identity.Denied("只有创建人或负责人可以修改")
			}
			if m.Revision != c.Revision {
				return todoConflict()
			}
			if m.Status != "active" && c.Action != "reopen" && c.Action != "archive" {
				return identity.Invalid("请先重新打开里程碑")
			}
		}
		if c.Action != "move" && (c.Date != "" || c.Future) || c.Action != "move" && c.Action != "skip" && c.Action != "restore" && (c.Original != "" || len(c.Revisions) > 0) {
			return identity.Invalid("里程碑操作无效")
		}
		if (c.Spec != nil) != (c.Action == "create" || c.Action == "edit") || c.Plan != nil && c.Action != "create" && c.Action != "plan" {
			return identity.Invalid("里程碑操作无效")
		}
		switch c.Action {
		case "create", "edit":
			if c.Action == "edit" {
				if c.Spec.Project != m.Project || c.Spec.Kind != m.Kind {
					return identity.Invalid("里程碑类型或项目不可更改")
				}
				for _, h := range m.History {
					if len(h.Change.Observations()) > 0 && (m.Metric != c.Spec.Metric || m.Aggregate != c.Spec.Aggregate || m.Unit != c.Spec.Unit) {
						return identity.Invalid("已有记录，不能更改指标口径")
					}
				}
			}
			// An edit from a scoped client cannot erase unseen associations.
			// Keep the original request intact for idempotency hashing.
			if c.Action == "edit" && p.Kind == "token" {
				spec := *c.Spec
				for _, kind := range milestoneSourceKinds {
					if !p.Can(milestoneSourceScope(kind)) || *spec.links(kind) == nil {
						*spec.links(kind) = *m.MilestoneSpec.links(kind)
					}
				}
				c.Spec = &spec
				if !p.Can("todos:read") {
					c.EditBindings = false
				}
			}
			if m.singleBatch() {
				// Older saved drafts omitted period tasks from todo_ids. Preserve those
				// associations unless the caller explicitly opted into occurrence editing.
				if !c.EditBindings {
					copySpec := *c.Spec
					copySpec.Todos = append([]string{}, c.Spec.Todos...)
					c.Spec = &copySpec
					for _, id := range m.Periods[0].Tasks {
						if !stringIn(c.Spec.Todos, id) {
							c.Spec.Todos = append(c.Spec.Todos, id)
						}
					}
				}
				m.Periods = []MilestonePeriod{}
			}
			m.MilestoneSpec = *c.Spec
			if e := validateMilestone(ctx, tx, b, p, m); e != nil {
				return e
			}
			if c.Plan != nil {
				if e := msPlan(ctx, tx, b, p, m, c.Plan); e != nil {
					return e
				}
			}
		case "bind", "unbind":
			if e := m.bind(*c.Binding, c.Action == "bind"); e != nil {
				return e
			}
			if e := validateMilestone(ctx, tx, b, p, m); e != nil {
				return e
			}
		case "plan":
			if e := msPlan(ctx, tx, b, p, m, c.Plan); e != nil {
				return e
			}
		case "collect", "checkin":
			// A collection adds evidence and measurements under one revision.
			// Never replace the spec or detach old sources (including period tasks).
			if len(c.ReportIDs) > 0 {
				m.Reports = append(slices.Clone(m.Reports), c.ReportIDs...)
				if e := validateMilestone(ctx, tx, b, p, m); e != nil {
					return e
				}
			}
			if e := validateCheckin(ctx, tx, b, p, m, c); e != nil {
				return e
			}
		case "move", "skip", "restore":
			if e := msMove(ctx, tx, b, p, m, c); e != nil {
				return e
			}
		case "finish":
			m.Status = "done"
		case "archive":
			m.Status = "archived"
		case "reopen":
			m.Status = "active"
		default:
			return identity.Invalid("里程碑操作无效")
		}
		m.Revision++
		m.History = append(m.History, MilestoneHistory{Actor: p.UserID, Agent: p.SourceAgent, At: time.Now().UTC(), Change: c})
		var e error
		out, e = msView(ctx, tx, b, p, *m)
		if e != nil {
			return e
		}
		// The chart reads the live projection, not the raw history. Do not
		// commit a partial projection if a source disappeared during the write.
		for _, id := range c.ReportIDs {
			if !msIncludes(out.MilestoneSources.Reports, id) {
				return store.ErrNotFound
			}
		}
		for _, pt := range c.Observations() {
			if !slices.ContainsFunc(out.Points, func(v MilestonePoint) bool {
				sameValue := v.Value == nil && pt.Value == nil || v.Value != nil && pt.Value != nil && *v.Value == *pt.Value
				return sameValue && v.Date == pt.Date && v.Report == pt.Report && v.Todo == pt.Todo && v.Note == pt.Note
			}) {
				return identity.Invalid("进展与来源不一致，请重新核对简报")
			}
		}
		if preview {
			return errPreview
		}
		saveTodoReplay(b, p, op, input, m.ID)
		return nil
	})
	if errors.Is(err, errPreview) {
		err = nil
	}
	return out, err
}
func msPlan(ctx context.Context, tx pgx.Tx, b *TodoBoard, p identity.Principal, m *Milestone, plan *MilestonePlan) error {
	if plan == nil || len(plan.Steps) == 0 || len(plan.Steps) > 12 || len(plan.Dates) == 0 || len(plan.Dates) > 120 || len(plan.Dates)*len(plan.Steps) > 120 {
		return identity.Invalid("每批最多 120 项任务，每期最多 12 步")
	}
	column := ""
	for _, col := range b.Columns {
		if !col.Done && !col.Archived {
			column = col.ID
			break
		}
	}
	seen := map[string]bool{}
	for _, h := range m.History {
		if h.Change.Plan != nil {
			for _, d := range h.Change.Plan.Dates {
				seen[d] = true
			}
		}
	}
	for _, v := range m.Periods {
		seen[v.Original] = true
		seen[v.Date] = true
	}
	series := make([]string, len(plan.Steps))
	for i := range series {
		series[i] = store.ID()
	}
	dates := append([]string{}, plan.Dates...)
	sort.Strings(dates)
	for i, d := range dates {
		if _, e := msDay(d); e != nil || d < m.Start || d > m.End || seen[d] {
			return identity.Invalid("期次重复或超出计划日期")
		}
		seen[d] = true
		period := MilestonePeriod{Original: d, Date: d, Steps: plan.Steps}
		for _, step := range plan.Steps {
			if strings.TrimSpace(step.Title) == "" || step.Offset < -365 || step.Offset > 365 {
				return identity.Invalid("请检查步骤名称与日期偏移")
			}
			t := Todo{ID: store.ID(), Title: strings.TrimSpace(step.Title), Domains: m.domains(), SourceID: fmt.Sprintf("milestone:%s:%s:%d", m.ID, d, len(period.Tasks)), ProjectID: m.Project, CreatorID: p.UserID, AssigneeID: step.Owner, ColumnID: column, Schedule: msSchedule(d, step.Offset), CreatedAt: time.Now().UTC()}
			if t.Schedule.StartDate < m.Start || t.Schedule.EndDate > m.End {
				return identity.Invalid("任务排期超出里程碑日期")
			}
			if len(plan.Dates) > 1 {
				t.Recurrence = &TodoOccurrence{SeriesID: series[len(period.Tasks)], Original: t.Schedule.StartDate, Index: i + 1, Rule: RepeatRule{Frequency: "custom", Until: msShift(dates[len(dates)-1], step.Offset)}}
			}
			if e := insertPlannedTodo(ctx, tx, b, p, t); e != nil {
				return e
			}
			period.Tasks = append(period.Tasks, t.ID)
		}
		if len(plan.Dates) == 1 && len(m.Periods) == 0 {
			if len(m.Todos)+len(period.Tasks) > 200 {
				return identity.Invalid("关联数量过多")
			}
			m.Todos = append(m.Todos, period.Tasks...)
		} else {
			m.Periods = append(m.Periods, period)
		}
	}
	sort.SliceStable(m.Periods, func(i, j int) bool { return m.Periods[i].Original < m.Periods[j].Original })
	return nil
}
func msMove(ctx context.Context, tx pgx.Tx, b *TodoBoard, p identity.Principal, m *Milestone, c MilestoneChange) error {
	if c.Action == "move" {
		if _, e := msDay(c.Date); e != nil || c.Date < m.Start || c.Date > m.End {
			return identity.Invalid("期次重复或超出计划日期")
		}
	}
	var delta int
	found := false
	for i := range m.Periods {
		period := &m.Periods[i]
		if period.Original == c.Original {
			found = true
			if c.Action == "move" {
				a, _ := msDay(c.Date)
				z, _ := msDay(period.Date)
				delta = int((a.Unix() - z.Unix()) / 86400)
			}
		} else if !found || !c.Future || c.Action != "move" || period.Skipped || period.Date != period.Original {
			continue
		}
		if period.Skipped != (c.Action == "restore") {
			return identity.Invalid("期次状态已变化")
		}
		next := msShift(period.Date, delta)
		if next < m.Start || next > m.End {
			return identity.Invalid("期次重复或超出计划日期")
		}
		for j, id := range period.Tasks {
			t := b.task(id)
			if t == nil || t.ProjectID != m.Project || t.Revision != c.Revisions[id] {
				return todoConflict()
			}
			if !todoWrite(p, *t) {
				return identity.Denied("无权修改其中一项任务的排期")
			}
			if t.Archived != period.Skipped || t.CompletedAt != nil || len(t.ReportIDs) > 0 || t.Review != nil || len(t.Comments) > 0 || t.Revision != 1 && (len(t.History) == 0 || !strings.HasPrefix(t.History[len(t.History)-1].Action, "milestone-")) {
				return identity.Invalid("已推进或手动调整的任务需要单独处理")
			}
			before := *t
			if c.Action == "move" {
				t.Schedule = msSchedule(next, period.Steps[j].Offset)
				if e := t.Schedule.Validate(false); e != nil {
					return e
				}
			} else {
				t.Archived = c.Action == "skip"
				b.Revision++
			}
			recordTodo(p, t, before, "milestone-"+c.Action)
			if e := todoNotify(ctx, tx, p, *t, []string{t.AssigneeID}, "todo-updated", eventDetail{action: "todo-schedule"}); e != nil {
				return e
			}
		}
		period.Skipped = c.Action == "skip"
		period.Date = next
	}
	if !found {
		return store.ErrNotFound
	}
	occupied := map[string]bool{}
	for _, v := range m.Periods {
		if occupied[v.Date] {
			return identity.Invalid("期次重复或超出计划日期")
		}
		occupied[v.Date] = true
	}
	return nil
}
