package assistant

import (
	"slices"
	"testing"

	"coflow/api/internal/workspace"
)

func TestMilestoneCollectionMergesOnlySameTargetAndRevision(t *testing.T) {
	type change = workspace.MilestoneChange
	zero := 0.0
	pt := workspace.MilestonePoint{Report: "a", Date: "2026-06-01", Value: &zero}
	for _, first := range []change{
		{Action: "collect", ID: "m", Revision: 1, ReportIDs: []string{"b"}},
		{Action: "checkin", ID: "m", Revision: 1, Point: &pt},
	} {
		draft := ToolArgs{Milestone: &first}
		prior := []Action{{ID: "a", Kind: "propose_milestone", State: "pending", Payload: mustJSON(draft)}}
		for _, other := range []change{
			{Action: "collect", ID: "other", Revision: 1, ReportIDs: []string{"b"}},
			{Action: "collect", ID: "m", Revision: 2, ReportIDs: []string{"b"}},
		} {
			if combineCheckins(prior, &other) != nil {
				t.Fatal("merged unrelated milestone drafts")
			}
		}
		next := change{Action: "collect", ID: "m", Revision: 1, ReportIDs: []string{"b", "old"}, Points: []workspace.MilestonePoint{pt, pt}}
		if got := combineCheckins(prior, &next); got == nil || got.ID != "a" || len(next.Points) != 1 || *next.Points[0].Value != 0 {
			t.Fatalf("lost evidence %+v", next)
		}
		if links := newReportLinks([]workspace.MilestoneRef{{ID: "old"}}, &next); !slices.Equal(links, []string{"b", "a"}) {
			t.Fatalf("expected new evidence once, got %v", links)
		}
		if autoTurnAllowed("propose_milestone", ToolArgs{Milestone: &next}) {
			t.Fatal("collection must require confirmation")
		}
	}
}
