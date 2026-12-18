package assistant

import (
	"coflow/api/internal/identity"
	"coflow/api/internal/store"
	"coflow/api/internal/workspace"
	"context"
	"encoding/json"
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
	point := obj(map[string]any{"todo_id": str, "date": str, "report_id": str, "note": str, "value": prop("number")}, "date")
	change := obj(map[string]any{"action": map[string]any{"type": "string", "enum": []string{"create", "edit", "plan", "checkin", "move", "skip", "restore", "finish", "archive", "reopen"}}, "id": str, "expected_revision": prop("integer"), "spec": spec, "edit_bindings": prop("boolean"), "plan": plan, "point": point, "original": str, "date": str, "future": prop("boolean")}, "action")
	return tool{"propose_milestone", "Prepare one milestone change for explicit confirmation. Read existing milestone first, supply id and expected_revision. create/edit: full spec incl all existing bindings, YYYY-MM-DD inclusive, release needs version, goal/campaign need metric, baseline, different target; latest snapshot or sum increments. Bind existing Todo occurrences by todo_ids. Only for explicitly requested multi-step batches use plan with distinct dates and offsets within milestone dates, at most 120 tasks. For recurrence use Todo tools first. checkin: dated observation with verified value, optional report_id and linked occurrence todo_id. move: original anchor, new date, optional future. skip/restore: original. No software deployment. Never infer measured values or completion from task counts.", map[string]any{"milestone": change}, []string{"milestone"}}
}
func (s *Service) milestoneTool(ctx context.Context, p identity.Principal, name string, a ToolArgs) (any, *Action, []Link, error) {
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
	id := store.ID()
	v, e := s.Workspace.ChangeMilestone(ctx, p, "preview:"+id, *c, true)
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
	return map[string]any{"action_id": id, "state": "awaiting_user_confirmation", "not_executed": true}, action, nil, nil
}
