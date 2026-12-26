package workspace

import (
	"fmt"
	"strings"
	"testing"

	"coflow/api/internal/identity"
)

func duplicateFixture() (*Service, *TodoBoard, identity.Principal) {
	p := identity.Principal{Kind: "session", Role: "member", UserID: "tester", TeamID: "synthetic"}
	b := newTodoBoard()
	b.Contexts = []ContextEntry{
		{ID: "a", CreatorID: p.UserID, Revision: 1, Title: "Alpha", Body: "Shared\r\nbody", State: "active", Visibility: "team", Kind: "document"},
		{ID: "b", CreatorID: p.UserID, Revision: 1, Title: "Beta", Body: "Shared\nbody", State: "active", Visibility: "team", Kind: "document"},
	}
	return &Service{TodoDemo: &TodoMemory{board: b}}, b, p
}

func mergeSelection(keep, duplicate string) ContextMergeInput {
	return ContextMergeInput{TargetID: keep, ExpectedRevision: 1, OperationID: "merge-once", Duplicates: []ContextMergeCopy{{ID: duplicate, ExpectedRevision: 1}}}
}

func TestContextDuplicateDiscoveryScansFullBodiesAndDirectory(t *testing.T) {
	s, b, p := duplicateFixture()
	prefix := strings.Repeat("测试", 120)
	a, last := b.Contexts[0], b.Contexts[1]
	a.Body, last.Body = prefix+a.Body, " \t"+prefix+last.Body+"\n"
	a.Domains, last.Domains = []string{"B", "A"}, []string{"A", "B"}
	b.Contexts = []ContextEntry{a}
	for i := range 125 {
		similar := a
		similar.ID = fmt.Sprintf("ab%03d", i)
		similar.Body += similar.ID
		b.Contexts = append(b.Contexts, similar)
	}
	b.Contexts = append(b.Contexts, last)
	groups, err := s.ContextDuplicates(t.Context(), p, ContextFilter{Domain: "A", TeamOnly: true, Offset: 10, Limit: 1})
	if err != nil || len(groups) != 1 || len(groups[0].Items) != 2 || groups[0].Items[1].ID != last.ID || len([]rune(groups[0].Preview)) != 160 {
		t.Fatal("directory was paged or bodies were matched by excerpt", err, groups)
	}
	for _, f := range []ContextFilter{{Project: "other"}, {Domain: "other"}, {Q: "Alpha"}, {Member: "other"}, {Source: "todo"}, {State: "pending"}} {
		if groups, err := s.ContextDuplicates(t.Context(), p, f); err != nil || len(groups) != 0 {
			t.Fatal("filter was ignored", f, err, groups)
		}
	}
}

func TestContextMergeRejectsIncompatibleEntries(t *testing.T) {
	for name, change := range map[string]func(*ContextEntry){
		"body":       func(x *ContextEntry) { x.Body = "Shared\n body" },
		"case":       func(x *ContextEntry) { x.Body = "shared\nbody" },
		"private":    func(x *ContextEntry) { x.Visibility = "personal" },
		"creator":    func(x *ContextEntry) { x.CreatorID = "other" },
		"project":    func(x *ContextEntry) { x.ProjectID = "other" },
		"domain":     func(x *ContextEntry) { x.Domains = []string{"other"} },
		"parent":     func(x *ContextEntry) { x.ParentID = "missing" },
		"kind":       func(x *ContextEntry) { x.Kind = "conclusion" },
		"pending":    func(x *ContextEntry) { x.State = "pending" },
		"archived":   func(x *ContextEntry) { x.State = "archived" },
		"review":     func(x *ContextEntry) { x.ReviewOn = "2029-01-01" },
		"validity":   func(x *ContextEntry) { x.ValidUntil = "2029-01-01" },
		"superseded": func(x *ContextEntry) { x.SupersededBy = "replacement" },
	} {
		t.Run(name, func(t *testing.T) {
			s, b, p := duplicateFixture()
			change(&b.Contexts[1])
			if groups, err := s.ContextDuplicates(t.Context(), p, ContextFilter{}); err != nil || len(groups) != 0 {
				t.Fatal("unsafe group offered", groups, err)
			}
			if _, err := s.MergeContexts(t.Context(), p, mergeSelection("a", "b")); err == nil {
				t.Fatal("forged selection accepted")
			}
		})
	}
}

func TestContextMergeProtectsReferencesOutsideSelection(t *testing.T) {
	for _, relation := range []string{"parent", "citation", "merged", "milestone"} {
		t.Run(relation, func(t *testing.T) {
			s, b, p := duplicateFixture()
			inbound := ContextEntry{ID: "outside", Visibility: "team", CreatorID: "other", Title: "External", Kind: "document", State: "active"}
			switch relation {
			case "parent":
				inbound.ParentID = "b"
			case "citation":
				inbound.Sources = []ContextSource{{Kind: "context", ID: "b", Revision: "1"}}
			case "merged":
				inbound.State, inbound.SupersededBy = "archived", "b"
			case "milestone":
				b.Milestones = []Milestone{{MilestoneSpec: MilestoneSpec{Contexts: []string{"b"}}}}
			}
			b.Contexts = append(b.Contexts, inbound)
			groups, err := s.ContextDuplicates(t.Context(), p, ContextFilter{Member: p.UserID})
			if err != nil || len(groups) != 1 || groups[0].RequiredTargetID != "b" || groups[0].Items[0].ID != "b" {
				t.Fatal("inbound relation not protected", groups, err)
			}
			if _, err = s.MergeContexts(t.Context(), p, mergeSelection("a", "b")); err == nil {
				t.Fatal("archived a linked entry")
			}
			got, err := s.MergeContexts(t.Context(), p, mergeSelection("b", "a"))
			if err != nil || got.ID != "b" || got.State != "active" {
				t.Fatal("could not keep linked entry", err, got)
			}
		})
	}
}

func TestContextMergeRechecksSourceVersionsAndLimits(t *testing.T) {
	for _, count := range []int{1, 21} {
		s, b, p := duplicateFixture()
		for i := range count {
			id := fmt.Sprintf("t%d", i)
			b.Tasks = append(b.Tasks, Todo{ID: id, Revision: 1})
			x := &b.Contexts[i%2]
			x.Sources = append(x.Sources, ContextSource{Kind: "todo", ID: id, Revision: "1"})
		}
		groups, err := s.ContextDuplicates(t.Context(), p, ContextFilter{})
		if err != nil || (len(groups) == 1) != (count == 1) {
			t.Fatal(count, groups, err)
		}
		if count == 1 {
			s.TodoDemo.board.Tasks[0].Revision++
		}
		if _, err = s.MergeContexts(t.Context(), p, mergeSelection("a", "b")); err == nil {
			t.Fatal("accepted stale or overflowing sources", count)
		}
	}
}
