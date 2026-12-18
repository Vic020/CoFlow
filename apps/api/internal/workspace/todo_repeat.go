package workspace

import (
	"context"
	"time"

	"coflow/api/internal/identity"
	"coflow/api/internal/store"
	"github.com/jackc/pgx/v5"
)

// Read older multi-date plans as task series without touching single launches,
// titles, schedules, histories, or IDs referenced by reports and events.
func (b *TodoBoard) recoverSeries() {
	if len(b.Milestones) == 0 {
		return
	}
	tasks := map[string]*Todo{}
	for i := range b.Tasks {
		tasks[b.Tasks[i].ID] = &b.Tasks[i]
	}
	for _, m := range b.Milestones {
		if len(m.Periods) < 2 {
			continue
		}
		type slot struct {
			task *Todo
			day  string
		}
		type key struct {
			index int
			title string
		}
		groups := map[key][]slot{}
		for _, period := range m.Periods {
			for j, id := range period.Tasks {
				t := tasks[id]
				if t == nil || t.Recurrence != nil || j >= len(period.Steps) {
					continue
				}
				step := period.Steps[j]
				k := key{j, step.Title}
				groups[k] = append(groups[k], slot{t, msShift(period.Original, step.Offset)})
			}
		}
		for _, slots := range groups {
			if len(slots) < 2 {
				continue
			}
			for i, x := range slots {
				x.task.Recurrence = &TodoOccurrence{SeriesID: slots[0].task.ID, Index: i + 1, Original: x.day, Rule: RepeatRule{Frequency: "custom", Until: slots[len(slots)-1].day}}
			}
		}
	}
}

// RepeatRule is a write command. Only the server can assign series IDs and
// original slots. Moving an occurrence changes Schedule, never its identity.
type RepeatRule struct {
	Frequency  string   `json:"frequency"`
	Until      string   `json:"until"`
	Weekdays   []int    `json:"weekdays,omitempty"`
	Additional []string `json:"additional_dates,omitempty"`
}
type TodoOccurrence struct {
	SeriesID string     `json:"series_id"`
	Original string     `json:"original"`
	Index    int        `json:"index"`
	Rule     RepeatRule `json:"rule"`
}

func scheduleDay(s *Schedule) string {
	if s == nil {
		return ""
	}
	if s.Kind == "date-range" {
		return s.StartDate
	}
	loc, e := time.LoadLocation(s.Timezone)
	if e != nil {
		return ""
	}
	t, e := time.Parse(time.RFC3339, s.StartAt)
	if e != nil {
		return ""
	}
	return t.In(loc).Format(time.DateOnly)
}

// Dates is shared by the assistant preview and the transactional write.
func (r RepeatRule) Dates(s *Schedule) ([]string, error) {
	if s == nil || s.Validate(false) != nil {
		return nil, identity.Invalid("请先设置有效的首期排期")
	}
	a, e := msDay(scheduleDay(s))
	z, f := msDay(r.Until)
	if e != nil || f != nil || !z.After(a) || z.After(a.AddDate(10, 0, 0)) {
		return nil, identity.Invalid("请检查重复结束日期")
	}
	if r.Frequency == "custom" {
		if len(r.Weekdays) != 0 || len(r.Additional) < 1 || len(r.Additional) > 119 {
			return nil, identity.Invalid("重复规则无效")
		}
		dates := []string{a.Format(time.DateOnly)}
		for _, date := range r.Additional {
			if _, err := msDay(date); err != nil || date <= dates[len(dates)-1] || date > r.Until {
				return nil, identity.Invalid("重复规则无效")
			}
			dates = append(dates, date)
		}
		return dates, nil
	}
	if len(r.Additional) != 0 {
		return nil, identity.Invalid("重复规则无效")
	}
	weekly := r.Frequency == "weekly" || r.Frequency == "biweekly"
	if !weekly && (len(r.Weekdays) > 0 || (r.Frequency != "daily" && r.Frequency != "workday" && r.Frequency != "monthly")) {
		return nil, identity.Invalid("重复规则无效")
	}
	days := map[int]bool{}
	for _, d := range r.Weekdays {
		if d < 0 || d > 6 || days[d] {
			return nil, identity.Invalid("重复规则无效")
		}
		days[d] = true
	}
	if len(days) == 0 {
		days[int(a.Weekday())] = true
	}
	var dates []string
	for d, i := a, 0; !d.After(z); d, i = d.AddDate(0, 0, 1), i+1 {
		wd := int(d.Weekday())
		week := (i + (int(a.Weekday())+6)%7) / 7
		if weekly && !days[wd] || r.Frequency == "biweekly" && week%2 == 1 || r.Frequency == "workday" && (wd == 0 || wd == 6) || r.Frequency == "monthly" && d.Day() != a.Day() {
			if i == 0 {
				return nil, identity.Invalid("首期日期不符合重复规则")
			}
			continue
		}
		dates = append(dates, d.Format(time.DateOnly))
		if len(dates) > 120 {
			return nil, identity.Invalid("每次请安排 2 至 120 期")
		}
	}
	if len(dates) < 2 {
		return nil, identity.Invalid("每次请安排 2 至 120 期")
	}
	return dates, nil
}

func nextSchedule(s Schedule, offset int) (*Schedule, error) {
	if s.Kind == "date-range" {
		s.StartDate = msShift(s.StartDate, offset)
		s.EndDate = msShift(s.EndDate, offset)
	} else {
		loc, err := time.LoadLocation(s.Timezone)
		if err != nil {
			return nil, identity.Invalid("时间范围或时区无效")
		}
		for _, field := range []*string{&s.StartAt, &s.EndAt} {
			instant, _ := time.Parse(time.RFC3339, *field)
			local := instant.In(loc)
			next := local.AddDate(0, 0, offset)
			if local.Format(time.TimeOnly) != next.Format(time.TimeOnly) || next.Format(time.DateOnly) != msShift(local.Format(time.DateOnly), offset) {
				return nil, identity.Invalid("该本地时间不存在，请重新选择")
			}
			*field = next.UTC().Format(time.RFC3339Nano)
		}
	}
	return &s, s.Validate(false)
}

func prepareRepeat(b *TodoBoard, p identity.Principal, t *Todo, r RepeatRule) ([]string, error) {
	if !todoWrite(p, *t) || p.LimitedGrant() {
		return nil, identity.Denied("无权维护此任务")
	}
	if t.Archived || t.CompletedAt != nil || b.column(t.ColumnID) == nil || b.column(t.ColumnID).Done {
		return nil, identity.Invalid("请选择未完成的任务列")
	}
	dates, e := r.Dates(t.Schedule)
	if e != nil {
		return nil, e
	}
	series, index := store.ID(), 1
	if old := t.Recurrence; old != nil {
		if old.Original != dates[0] {
			return nil, identity.Invalid("请从未改期的最后一期续排")
		}
		series, index = old.SeriesID, old.Index
		for _, v := range b.Tasks {
			if other := v.Recurrence; other != nil && other.SeriesID == series && (other.Index > index || (v.ID != t.ID && stringIn(dates[1:], scheduleDay(v.Schedule)))) {
				return nil, identity.Invalid("请从未改期的最后一期续排")
			}
		}
	}
	t.Recurrence = &TodoOccurrence{SeriesID: series, Original: dates[0], Index: index, Rule: r}
	return dates, nil
}

// Create only the remaining slots. Each starts in the first open column
// with its own activity and revision. Evidence, blockers, approvals, links to
// reports and milestone membership apply to the selected occurrence only.
func appendOccurrences(ctx context.Context, tx pgx.Tx, b *TodoBoard, p identity.Principal, first Todo, dates []string) error {
	column := ""
	for _, c := range b.Columns {
		if !c.Archived && !c.Done {
			column = c.ID
			break
		}
	}
	start, _ := msDay(dates[0])
	for i, d := range dates[1:] {
		day, _ := msDay(d)
		offset := int(day.Sub(start) / (24 * time.Hour))
		schedule, e := nextSchedule(*first.Schedule, offset)
		if e != nil {
			return e
		}
		occ := *first.Recurrence
		occ.Original = d
		occ.Index += i + 1
		t := Todo{ID: store.ID(), SourceID: "series:" + occ.SeriesID + ":" + d, CreatorID: p.UserID, Title: first.Title, Body: first.Body, ColumnID: column, AssigneeID: first.AssigneeID, ProjectID: first.ProjectID, Domains: first.Domains, Priority: first.Priority, Links: first.Links, Agent: first.Agent, Model: first.Model, Schedule: schedule, Recurrence: &occ, CreatedAt: time.Now().UTC(), Review: draftReview(first.Review)}
		if first.DueDate != "" {
			t.DueDate = msShift(first.DueDate, offset)
		}
		if e = insertPlannedTodo(ctx, tx, b, p, t); e != nil {
			return e
		}
	}
	return nil
}

func insertPlannedTodo(ctx context.Context, tx pgx.Tx, b *TodoBoard, p identity.Principal, t Todo) error {
	t.Comments = []TodoComment{}
	if e := validateTodo(ctx, tx, p, b, &t, nil); e != nil {
		return e
	}
	b.Tasks = append(b.Tasks, t)
	v := &b.Tasks[len(b.Tasks)-1]
	if e := todoMove(b, v, t.ColumnID, "", ""); e != nil {
		return e
	}
	recordTodo(p, v, Todo{}, "created", t.Agent, t.Model)
	b.Revision++
	return todoNotify(ctx, tx, p, *v, []string{v.AssigneeID}, "todo-created", eventDetail{action: "todo-created"})
}
