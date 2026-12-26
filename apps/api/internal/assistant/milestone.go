package assistant

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"sort"

	"coflow/api/internal/identity"
	"coflow/api/internal/store"
	"coflow/api/internal/workspace"
)

func (in ChatInput) validateMilestoneRequest() error {
	c := in.Context
	if c.MilestoneAction == "" {
		return nil
	}
	if in.ApprovalMode != "manual" {
		return invalid("请选择有效的批准方式")
	}
	if in.WebEnabled || len(in.MCPIDs) > 0 || in.ContextAuto != nil || in.JobMode || in.DiagnoseTurn != 0 || in.TemplateID != "" || in.PinnedTemplate != nil || c.DigestCard != "" || c.DigestSource != "" {
		return invalid("AI 操作范围无效")
	}
	if c.MilestoneAction == "collect" && c.Milestone != "" || c.MilestoneAction == "organize" && c.Milestone == "" {
		return nil
	}
	return invalid("AI 操作范围无效")
}

func (c PageContext) sameMilestoneRequest(other PageContext) bool {
	return c.MilestoneAction == "" && other.MilestoneAction == "" ||
		c.MilestoneAction == other.MilestoneAction && c.Milestone == other.Milestone &&
			c.Project == other.Project && c.Domain == other.Domain && c.Member == other.Member
}

// Button launches are scoped by the server, even when a model supplies a
// broader project, attempts a full edit, or asks to create the same goal twice.
func (scope PageContext) guardMilestoneProposal(a *ToolArgs, drafts []Action) error {
	c := a.Milestone
	if c == nil {
		return invalid("请填写里程碑信息")
	}
	if scope.MilestoneAction != "" {
		switch c.Action {
		case "checkin":
			if !reportMeasurements(c) {
				return invalid("批量补录的每条进展都需要实测值和来源简报")
			}
			c.Action, c.Points, c.Point = "collect", c.Observations(), nil
		case "collect":
		case "create":
			s := c.Spec
			if scope.MilestoneAction != "organize" || c.Plan != nil || s == nil ||
				scope.Project != "" && s.Project != scope.Project || scope.Domain != "" && s.Domain != scope.Domain ||
				scope.Member != "" && s.Owner != scope.Member {
				return invalid("AI 操作范围无效")
			}
			for _, d := range drafts {
				var previous ToolArgs
				if d.Kind == "propose_milestone" && json.Unmarshal(d.Payload, &previous) == nil &&
					previous.Milestone != nil && previous.Milestone.Spec != nil && s.SameGoal(*previous.Milestone.Spec) {
					return invalid("同一项目和日期已有相同目标，请收集已有里程碑的进展")
				}
			}
			c.AvoidDuplicate = true
		default:
			return invalid("AI 操作范围无效")
		}
	}
	if c.Action == "collect" {
		a.ProjectID, a.Domain, a.MemberID = scope.Project, scope.Domain, scope.Member
		a.MilestoneID = scope.Milestone
	}
	return nil
}

func milestoneTool() tool {
	return milestoneProposalTool("")
}

func milestoneProposalTool(mode string) tool {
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
	if mode != "" {
		actions := []string{"collect"}
		fields := map[string]any{"id": str, "expected_revision": prop("integer"), "points": points, "report_ids": ids}
		description := "Prepare one collection for explicit confirmation per existing active milestone. Read the target first. Supply id and expected_revision. Include new same-project report_ids and/or all verified points with measurement date YYYY-MM-DD, value and report_id. Never infer metrics from activity. Releases use report_ids only."
		if mode == "organize" {
			fields["spec"] = spec
			actions = append(actions, "create")
			description += " Only for genuinely missing goals use create with spec, including existing task or schedule bindings. Releases need version. Goals and campaigns need metric and target."
		}
		fields["action"] = map[string]any{"type": "string", "enum": actions}
		return tool{"propose_milestone", description, map[string]any{"milestone": obj(fields, "action")}, []string{"milestone"}}
	}
	change := obj(map[string]any{"action": map[string]any{"type": "string", "enum": []string{"create", "edit", "plan", "checkin", "collect", "move", "skip", "restore", "finish", "archive", "reopen"}}, "id": str, "expected_revision": prop("integer"), "spec": spec, "edit_bindings": prop("boolean"), "plan": plan, "point": point, "points": points, "report_ids": ids, "original": str, "date": str, "future": prop("boolean")}, "action")
	return tool{"propose_milestone", "Prepare one milestone change for explicit confirmation. Read existing milestone first, supply id and expected_revision. create/edit: full spec incl all existing bindings, YYYY-MM-DD inclusive, release needs version, goal/campaign need metric, baseline, different target; latest snapshot or sum increments. Bind existing Todo occurrences by todo_ids. Only for explicitly requested multi-step batches use plan with distinct dates and offsets within milestone dates, at most 120 tasks. For recurrence use Todo tools first. collect: one additive proposal per existing active milestone, with report_ids and/or points. Use same-project evidence only. Skip existing links, keep all settings. Releases use report_ids only. checkin: use points for a report backfill. Include ALL missing observations in ONE array, each with measurement date YYYY-MM-DD, numeric value and report_id. A latest snapshot report may cover distinct dates, a sum report counts once. For a single update use point instead. Optional todo_id must be linked. move: original anchor, new date, optional future. skip/restore: original. No software deployment. Never infer measured values or completion from task counts.", map[string]any{"milestone": change}, []string{"milestone"}}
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
			// Each history entry may duplicate a whole spec or batch. Use
			// the current, visible evidence instead of old source snapshots.
			v.History = nil
			if a.MilestoneID == "" {
				v.Notes = ""
				v.Periods = nil
				v.Points = nil
				v.MilestoneSpec.Todos, v.MilestoneSpec.Events = nil, nil
				v.MilestoneSpec.Reports, v.MilestoneSpec.Contexts = nil, nil
				v.MilestoneSources = workspace.MilestoneSources{}
			}
			filtered = append(filtered, *v)
		}
		start, end := sourceWindow(a.Offset, filtered)
		for _, v := range filtered[start:end] {
			links = append(links, Link{v.Title, "/milestone?filters=1&id=" + v.ID})
		}
		return map[string]any{"items": filtered[start:end], "applied_filters": a.filters(), "summary_only": a.MilestoneID == "", "total": len(filtered), "next_offset": end, "has_more": end < len(filtered)}, nil, links, nil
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
	if c.Action == "collect" && (c.ID == "" || a.MilestoneID != "" && a.MilestoneID != c.ID || c.Point != nil || !mergeableEvidence(c)) {
		return nil, nil, nil, invalid("里程碑操作无效")
	}
	if c.Action == "collect" || c.Points != nil && reportMeasurements(c) && c.ID != "" && len(c.Points) <= workspace.MaxMilestonePoints {
		items, err := s.Workspace.Milestones(ctx, p, a.ProjectID, c.ID)
		if errors.Is(err, store.ErrNotFound) {
			return nil, nil, nil, invalid("请核对里程碑和同项目来源简报")
		}
		if err != nil {
			return nil, nil, nil, err
		}
		m := items[0]
		if c.Action == "collect" {
			if a.Domain != "" && m.Domain != a.Domain || a.MemberID != "" && m.Owner != a.MemberID {
				return nil, nil, nil, invalid("请核对里程碑和同项目来源简报")
			}
			p.SourceAgent = "CoFlow Assistant"
			c.ReportIDs = newReportLinks(m.MilestoneSources.Reports, c)
		}
		c.Points, recorded = missingMeasurements(m.Points, c.Points)
		if len(c.Points) == 0 && len(c.ReportIDs) == 0 {
			return map[string]any{"already_recorded_dates": recorded, "prepared_count": 0, "prepared_report_ids": []string{}, "not_executed": true}, nil, nil, nil
		}
	}
	v, e := s.Workspace.ChangeMilestone(ctx, p, "preview:"+id, *c, true)
	if errors.Is(e, store.ErrNotFound) && (c.Action == "checkin" || c.Action == "collect") {
		return nil, nil, nil, invalid("请核对里程碑和同项目来源简报")
	}
	if e != nil {
		return nil, nil, nil, e
	}
	draft := ToolArgs{Milestone: c, ProjectID: v.Project, OrganizedMilestone: c.AvoidDuplicate}
	for _, ref := range v.MilestoneSources.Reports {
		if slices.Contains(c.ReportIDs, ref.ID) {
			draft.CollectedReports = append(draft.CollectedReports, ref)
		}
	}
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
	if c.Action == "collect" {
		result["prepared_report_ids"] = c.ReportIDs
	}
	if c.Action == "checkin" || c.Action == "collect" {
		result["prepared_dates"] = measurementDates(c)
		result["prepared_count"] = len(c.Observations())
		result["already_recorded_dates"] = recorded
	}
	return result, action, nil, nil
}

// A milestone can already expose a report via a linked Todo or check-in.
// Link each new source once, including sources supplied only in points.
func newReportLinks(existing []workspace.MilestoneRef, c *workspace.MilestoneChange) []string {
	seen := map[string]bool{}
	for _, ref := range existing {
		seen[ref.ID] = true
	}
	var added []string
	add := func(id string) {
		if !seen[id] {
			seen[id] = true
			added = append(added, id)
		}
	}
	for _, id := range c.ReportIDs {
		add(id)
	}
	for _, pt := range c.Points {
		add(pt.Report)
	}
	return added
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
		if pt.Report != "" && pt.Value != nil {
			k := key{pt.Date, pt.Report, pt.Todo, *pt.Value}
			if saved, ok := seen[k]; ok {
				if saved {
					recorded = append(recorded, pt.Date)
				}
				continue
			}
			seen[k] = false
		}
		missing = append(missing, pt)
	}
	sort.SliceStable(missing, func(i, j int) bool { return missing[i].Date < missing[j].Date })
	return missing, recorded
}

// Models may split a backfill over several tool calls. Only combine unpersisted
// drafts from this turn. Preview the union again before replacing the old draft.
func combineCheckins(actions []Action, c *workspace.MilestoneChange) *Action {
	if !mergeableEvidence(c) {
		return nil
	}
	for i := range actions {
		old := &actions[i]
		var args ToolArgs
		if old.Kind != "propose_milestone" || old.State != "pending" || json.Unmarshal(old.Payload, &args) != nil {
			continue
		}
		prev := args.Milestone
		if !mergeableEvidence(prev) || prev.ID != c.ID || prev.Revision != c.Revision {
			continue
		}
		more, _ := missingMeasurements(prev.Observations(), c.Observations())
		if prev.Action == "collect" || c.Action == "collect" {
			c.Action = "collect"
			c.ReportIDs = append(prev.ReportIDs, c.ReportIDs...)
			c.Points = append(prev.Observations(), more...)
			c.Point = nil
		} else if len(more) == 0 {
			c.Point, c.Points = prev.Point, prev.Points
		} else {
			c.Points = append(prev.Observations(), more...)
			c.Point = nil
		}
		return old
	}
	return nil
}

func mergeableEvidence(c *workspace.MilestoneChange) bool {
	if c == nil {
		return false
	}
	if c.Action == "collect" && c.Point == nil && len(c.Points) == 0 {
		return len(c.ReportIDs) > 0
	}
	return reportMeasurements(c)
}

func reportMeasurements(c *workspace.MilestoneChange) bool {
	if c == nil || c.Action != "checkin" && c.Action != "collect" || (c.Point != nil && c.Points != nil) || len(c.Observations()) == 0 {
		return false
	}
	for _, pt := range c.Observations() {
		if pt.Report == "" || pt.Value == nil {
			return false
		}
	}
	return true
}
