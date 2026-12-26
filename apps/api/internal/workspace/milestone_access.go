package workspace

import (
	"slices"

	"coflow/api/internal/identity"
)

func milestoneAccess(p identity.Principal) bool {
	return !p.LimitedGrant() && p.Can("milestones:read")
}

func milestoneSourceScope(kind string) string {
	switch kind {
	case "todo":
		return "todos:read"
	case "event":
		return "calendar:read"
	case "report":
		return "reports:read"
	case "context":
		return "context:read"
	}
	return ""
}

type MilestoneBinding struct {
	Kind string `json:"kind"`
	ID   string `json:"id"`
}

func (s *MilestoneSpec) links(kind string) *[]string {
	switch kind {
	case "todo":
		return &s.Todos
	case "event":
		return &s.Events
	case "report":
		return &s.Reports
	case "context":
		return &s.Contexts
	}
	return nil
}

var milestoneSourceKinds = []string{"todo", "event", "report", "context"}

// Authorize before resolving IDs or checking a replay. A milestone grant
// never authorizes editing a Todo or looking up a source in another module.
func (c MilestoneChange) authorize(p identity.Principal) error {
	if !milestoneAccess(p) || !p.Can("milestones:write") {
		return identity.Denied("需要里程碑读写权限")
	}
	if c.Action == "collect" {
		// Only trusted in-process assistant drafts can combine bindings and
		// observations. A direct API request cannot opt itself into this path.
		if p.SourceAgent == "" || p.Kind != "session" || !p.Can("reports:read") {
			return identity.Denied("需要里程碑读写权限")
		}
		if c.Point != nil || c.EditBindings || len(c.ReportIDs)+len(c.Points) == 0 || len(c.ReportIDs) > 200 {
			return identity.Invalid("里程碑操作无效")
		}
	} else if c.ReportIDs != nil || (c.Point != nil || c.Points != nil) != (c.Action == "checkin") {
		return identity.Invalid("里程碑操作无效")
	}
	if c.Points != nil && (c.Point != nil || len(c.Points) == 0 || len(c.Points) > MaxMilestonePoints) {
		return identity.Invalid("里程碑操作无效")
	}
	if (c.Binding != nil) != (c.Action == "bind" || c.Action == "unbind") {
		return identity.Invalid("里程碑操作无效")
	}
	if c.Binding != nil && (milestoneSourceScope(c.Binding.Kind) == "" || c.Binding.ID == "") {
		return identity.Invalid("里程碑操作无效")
	}
	for _, kind := range milestoneSourceKinds {
		scope := milestoneSourceScope(kind)
		if p.Can(scope) {
			continue
		}
		if c.Binding != nil && c.Binding.Kind == kind ||
			c.Spec != nil && len(*c.Spec.links(kind)) > 0 {
			return identity.Denied("需要 " + scope + " 权限")
		}
		for _, pt := range c.Observations() {
			if kind == "todo" && pt.Todo != "" || kind == "report" && pt.Report != "" {
				return identity.Denied("需要 " + scope + " 权限")
			}
		}
	}
	if c.Plan != nil || c.Action == "plan" || c.Action == "move" || c.Action == "skip" || c.Action == "restore" {
		if !p.Can("todos:read") || !p.Can("todos:write") {
			return identity.Denied("需要任务读写权限")
		}
	}
	return nil
}

// Only direct bindings can be removed. Generated periods keep ownership of
// their Todo list. Detach the slice so editing never changes an old snapshot.
func (m *Milestone) bind(link MilestoneBinding, add bool) error {
	ids := m.MilestoneSpec.links(link.Kind)
	if ids == nil || link.ID == "" {
		return identity.Invalid("里程碑操作无效")
	}
	i := slices.Index(*ids, link.ID)
	if add {
		if i >= 0 {
			return identity.Invalid("关联记录重复或不可用")
		}
		*ids = append(slices.Clone(*ids), link.ID)
	} else {
		if i < 0 {
			return identity.Invalid("关联记录重复或不可用")
		}
		*ids = slices.Delete(slices.Clone(*ids), i, i+1)
	}
	return nil
}

func (refs *MilestoneSources) byKind(kind string) *[]MilestoneRef {
	switch kind {
	case "todo":
		return &refs.Todos
	case "event":
		return &refs.Events
	case "report":
		return &refs.Reports
	case "context":
		return &refs.Contexts
	}
	return nil
}

func (refs *MilestoneSources) restrict(p identity.Principal) {
	for _, kind := range milestoneSourceKinds {
		if scope := milestoneSourceScope(kind); !p.Can(scope) {
			*refs.byKind(kind) = []MilestoneRef{}
			refs.Omitted = append(refs.Omitted, scope)
		}
	}
}

// Apply the same projection on reads, previews, writes and idempotent
// retries. The board and its saved history must remain untouched.
func (v *MilestoneView) restrict(p identity.Principal) {
	v.Editable = v.Editable && p.Can("milestones:write")
	if p.Kind != "token" {
		return
	}
	v.MilestoneSources.restrict(p)
	visible := map[string]map[string]bool{}
	for _, kind := range milestoneSourceKinds {
		allowed := map[string]bool{}
		for _, ref := range *v.MilestoneSources.byKind(kind) {
			allowed[ref.ID] = true
		}
		visible[kind] = allowed
		ids := v.MilestoneSpec.links(kind)
		*ids = slices.DeleteFunc(slices.Clone(*ids), func(id string) bool { return !allowed[id] })
	}
	if !p.Can("todos:read") {
		v.Periods = []MilestonePeriod{}
	}
	for i := range v.Points {
		pt := &v.Points[i]
		if !visible["todo"][pt.Todo] {
			pt.Todo = ""
		}
		if !visible["report"][pt.Report] {
			pt.Report = ""
		}
	}
	// Historical requests may reference detached, private or deleted sources.
	// Tokens receive the audit trail and the live evidence above, never raw requests.
	v.History = slices.Clone(v.History)
	for i, h := range v.History {
		c := h.Change
		v.History[i].Change = MilestoneChange{Action: c.Action, ID: c.ID, Revision: c.Revision}
	}
}
