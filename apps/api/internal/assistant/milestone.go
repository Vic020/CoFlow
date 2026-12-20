package assistant

import (
	"coflow/api/internal/identity"
	"coflow/api/internal/store"
	"coflow/api/internal/workspace"
	"context"
	"encoding/json"
	"errors"
	"sort"
)

func milestoneTool() tool {
	obj := func(fields map[string]any, required ...string) map[string]any {
		return map[string]any{"type": "object", "properties": fields, "required": required, "additionalProperties": false}
	}
	array := func(item any) any { return map[string]any{"type": "array", "items": item} }
	str := prop("string")
	ids := array(str)
	spec := obj(map[string]any{"title": str, "kind": map[string]any{"type": "string", "enum": []string{"release", "goal", "campaign"}}, "project_id": str, "domain": str, "assignee_id": str, "start": str, "end": str, "version": str, "changelog": str, "metric": str, "unit": str, "target": prop("number"), "baseline": prop("number"), "aggregate": map[string]any{"type": "string", "enum": []string{"sum", "latest"}}, "todo_ids": ids, "event_ids": ids, "report_ids": ids, "context_ids": ids}, "kind", "title", "project_id", "start", "end")
	step := obj(map[string]any{"title": str, "offset": prop("integer"), "assignee_id": str}, "title", "offset")
	plan := obj(map[string]any{"dates": ids, "steps": array(step)}, "dates", "steps")
	fields := map[string]any{"todo_id": str, "date": str, "report_id": str, "note": str, "value": prop("number")}
	point := obj(fields, "date")
	points := map[string]any{"type": "array", "items": obj(fields, "date", "value", "report_id"), "minItems": 1, "maxItems": workspace.MaxMilestonePoints}
	change := obj(map[string]any{"action": map[string]any{"type": "string", "enum": []string{"create", "edit", "plan", "checkin", "move", "skip", "restore", "finish", "archive", "reopen"}}, "id": str, "expected_revision": prop("integer"), "spec": spec, "edit_bindings": prop("boolean"), "plan": plan, "point": point, "points": points, "original": str, "date": str, "future": prop("boolean")}, "action")
	return tool{"propose_milestone", "Prepare one milestone change for explicit confirmation. Read existing milestone first, supply id and expected_revision. create/edit: full spec incl all existing bindings, YYYY-MM-DD inclusive, release needs version, goal/campaign need metric, baseline, different target; latest snapshot or sum increments. Bind existing Todo occurrences by todo_ids. Only for explicitly requested multi-step batches use plan with distinct dates and offsets within milestone dates, at most 120 tasks. For recurrence use Todo tools first. checkin: use points for a report backfill. Include ALL missing observations in ONE array, each with measurement date YYYY-MM-DD, numeric value and report_id. A latest snapshot report may cover distinct dates, a sum report counts once. For a single update use point instead. Optional todo_id must be linked. move: original anchor, new date, optional future. skip/restore: original. No software deployment. Never infer measured values or completion from task counts.", map[string]any{"milestone": change}, []string{"milestone"}}
}
func (s *Service) milestoneTool(ctx context.Context, p identity.Principal, name string, a ToolArgs, drafts []Action) (any, *Action, []Link, error) {
	if name == "read_milestones" {
		items, e := s.Workspace.Milestones(ctx, p, a.ProjectID, a.MilestoneID)
		if e != nil {
			return nil, nil, nil, e
		}
		var links []Link
		filtered := items[:0]
		for i := range items {
			v := &items[i]
			if a.Domain != "" && v.Domain != a.Domain || a.MemberID != "" && v.Owner != a.MemberID {
				continue
			}
			links = append(links, Link{v.Title, "/milestone?filters=1&id=" + v.ID})
			if a.MilestoneID == "" {
				v.History = nil
				v.Notes = ""
				v.Periods = nil
				v.Points = nil
				v.MilestoneSources = workspace.MilestoneSources{}
			}
			filtered = append(filtered, *v)
		}
		return map[string]any{"items": filtered, "applied_filters": a.filters(), "summary_only": a.MilestoneID == ""}, nil, links, nil
	}
	c := a.Milestone
	if c == nil {
		return nil, nil, nil, invalid("请填写里程碑信息")
	}
	c.Revisions = nil
	if c.Action == "move" || c.Action == "skip" || c.Action == "restore" {
		if c.ID == "" {
			return nil, nil, nil, invalid("请填写里程碑信息")
		}
		items, e := s.Workspace.Milestones(ctx, p, "", c.ID)
		if e != nil {
			return nil, nil, nil, e
		}
		c.Revisions = map[string]int{}
		for _, t := range items[0].MilestoneSources.Todos {
			c.Revisions[t.ID] = t.Revision
		}
	}
	var recorded []string
	id := store.ID()
	if prior := combineCheckins(drafts, c); prior != nil {
		id = prior.ID
	}
	if c.Points != nil && reportMeasurements(c) && c.ID != "" && len(c.Points) <= workspace.MaxMilestonePoints {
		items, err := s.Workspace.Milestones(ctx, p, "", c.ID)
		if errors.Is(err, store.ErrNotFound) {
			return nil, nil, nil, invalid("请核对里程碑和同项目来源简报")
		}
		if err != nil {
			return nil, nil, nil, err
		}
		c.Points, recorded = missingMeasurements(items[0].Points, c.Points)
		if len(c.Points) == 0 {
			return map[string]any{"already_recorded_dates": recorded, "prepared_count": 0, "not_executed": true}, nil, nil, nil
		}
	}
	v, e := s.Workspace.ChangeMilestone(ctx, p, "preview:"+id, *c, true)
	if errors.Is(e, store.ErrNotFound) && c.Action == "checkin" {
		return nil, nil, nil, invalid("请核对里程碑和同项目来源简报")
	}
	if e != nil {
		return nil, nil, nil, e
	}
	draft := ToolArgs{Milestone: c, ProjectID: v.Project}
	catalog, err := s.Workspace.Catalog(ctx, p)
	if err != nil {
		return nil, nil, nil, err
	}
	for _, category := range catalog {
		if category.Kind == "project" && category.ID == v.Project {
			draft.ProjectName = category.Name
			break
		}
	}
	payload, err := json.Marshal(draft)
	if err != nil {
		return nil, nil, nil, err
	}
	action := &Action{ID: id, Kind: name, Title: v.Title, Payload: payload, State: "pending"}
	result := map[string]any{"action_id": id, "state": "awaiting_user_confirmation", "not_executed": true}
	if c.Action == "checkin" {
		result["prepared_dates"] = measurementDates(c)
		result["prepared_count"] = len(c.Observations())
		result["already_recorded_dates"] = recorded
	}
	return result, action, nil, nil
}

func measurementDates(c *workspace.MilestoneChange) []string {
	var dates []string
	for _, pt := range c.Observations() {
		dates = append(dates, pt.Date)
	}
	return dates
}

// A follow-up often includes the whole table. Remove only identical measurements,
// leaving conflicting values for the same date or source to fail validation.
func missingMeasurements(saved, proposed []workspace.MilestonePoint) ([]workspace.MilestonePoint, []string) {
	type key struct {
		date, report, todo string
		value              float64
	}
	seen := map[key]bool{}
	var missing []workspace.MilestonePoint
	var recorded []string
	for _, pt := range saved {
		if pt.Report != "" && pt.Value != nil {
			seen[key{pt.Date, pt.Report, pt.Todo, *pt.Value}] = true
		}
	}
	for _, pt := range proposed {
		if pt.Report != "" && pt.Value != nil && seen[key{pt.Date, pt.Report, pt.Todo, *pt.Value}] {
			recorded = append(recorded, pt.Date)
			continue
		}
		missing = append(missing, pt)
	}
	sort.SliceStable(missing, func(i, j int) bool { return missing[i].Date < missing[j].Date })
	return missing, recorded
}

// Models may split a backfill over several tool calls. Only combine unpersisted
// drafts from this turn. Preview the union again before replacing the old draft.
func combineCheckins(actions []Action, c *workspace.MilestoneChange) *Action {
	if !reportMeasurements(c) {
		return nil
	}
	for i := range actions {
		old := &actions[i]
		var args ToolArgs
		if old.Kind != "propose_milestone" || old.State != "pending" || json.Unmarshal(old.Payload, &args) != nil {
			continue
		}
		prev := args.Milestone
		if !reportMeasurements(prev) || prev.ID != c.ID || prev.Revision != c.Revision {
			continue
		}
		more, _ := missingMeasurements(prev.Observations(), c.Observations())
		if len(more) == 0 {
			c.Point, c.Points = prev.Point, prev.Points
		} else {
			c.Points = append(prev.Observations(), more...)
			c.Point = nil
		}
		return old
	}
	return nil
}

func reportMeasurements(c *workspace.MilestoneChange) bool {
	if c == nil || c.Action != "checkin" || (c.Point != nil && c.Points != nil) || len(c.Observations()) == 0 {
		return false
	}
	for _, pt := range c.Observations() {
		if pt.Report == "" || pt.Value == nil {
			return false
		}
	}
	return true
}
