package assistant

import (
	"context"
	"encoding/json"
	"maps"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"coflow/api/internal/identity"
	"coflow/api/internal/workspace"
)

// A table can flag a discrepancy, but never supplies a value, a source or
// permission to write. Compare measurement days only, not report timestamps.
var tableDay = regexp.MustCompile(`^(?:([0-9]{4})[-/.年])?([0-9]{1,2})[-/.月]([0-9]{1,2})日?$`)
var numericCell = regexp.MustCompile(`^[+-]?(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:[.][0-9]+)?(?:[eE][+-]?[0-9]+)?`)

func uncoveredDays(text string, m workspace.MilestoneView, draft []workspace.MilestonePoint) map[string]float64 {
	covered := map[string]bool{}
	for _, pt := range m.Points {
		if pt.Value != nil {
			covered[pt.Date] = true
		}
	}
	proposed := map[string]float64{}
	for _, pt := range draft {
		covered[pt.Date] = true
		proposed[pt.Date] = *pt.Value
	}
	missing := map[string]float64{}
	matched := false
	for _, line := range strings.Split(text, "\n") {
		cells := strings.Split(strings.Trim(strings.TrimSpace(line), "|"), "|")
		for i := 0; i < 2 && i+1 < len(cells); i++ {
			day := tableDay.FindStringSubmatch(strings.Trim(cells[i], " *`_"))
			if day == nil {
				continue
			}
			number := numericCell.FindString(strings.Trim(cells[i+1], " *`_"))
			value, err := strconv.ParseFloat(strings.ReplaceAll(number, ",", ""), 64)
			if err != nil {
				continue
			}
			year := day[1]
			if year == "" {
				if m.Start[:4] != m.End[:4] {
					continue
				}
				year = m.Start[:4]
			}
			t, err := time.Parse("2006-1-2", year+"-"+day[2]+"-"+day[3])
			date := t.Format(time.DateOnly)
			if err != nil || date < m.Start || date > m.End {
				continue
			}
			if !covered[date] {
				missing[date] = value
			}
			if v, ok := proposed[date]; ok && v == value {
				matched = true
			}
			break
		}
	}
	if !matched {
		return nil
	}
	return missing
}

// Reconcile a single target only. Never apply free-form text or silently
// broaden an approval. Corrections must pass the same preview as the initial
// draft, and an incomplete draft is never eligible for automatic execution.
func (s *Service) reviewMilestoneCheckin(ctx context.Context, p identity.Principal, config Config, key string, prompt []message, behavior *Behavior, turn *Turn, round int, record func(RunEvent), allowReview bool) {
	if !strings.Contains(turn.Reply, "|") {
		return
	}
	var card *Action
	var draft ToolArgs
	for i := range turn.Actions {
		a := &turn.Actions[i]
		if a.Kind != "propose_milestone" {
			continue
		}
		if card != nil || json.Unmarshal(a.Payload, &draft) != nil || !reportMeasurements(draft.Milestone) {
			return
		}
		card = a
	}
	if card == nil {
		return
	}
	c := draft.Milestone
	items, err := s.Workspace.Milestones(ctx, p, "", c.ID)
	if err != nil || len(items) != 1 || items[0].Aggregate != "latest" {
		return
	}
	m := items[0]
	gaps := uncoveredDays(turn.Reply, m, c.Observations())
	if len(gaps) == 0 {
		return
	}
	dates := slices.Sorted(maps.Keys(gaps))
	record(RunEvent{Phase: "review", Count: len(gaps)})
	if allowReview && m.Revision == c.Revision && len(gaps)+len(c.Observations()) <= workspace.MaxMilestonePoints {
		// Only one corrective generation, using the existing provider, evidence,
		// token budget and cancellation policy. Do not stream a second answer.
		prompt = append(prompt, message{"role": "assistant", "content": turn.Reply}, message{"role": "user", "content": "Consistency check only. The answer mentions measurement dates absent from the saved data and pending change: " + strings.Join(dates, ", ") + ". Only if the original request covers those dates, return ONE propose_milestone checkin with points for the missing dates only, using the same milestone and revision. Verify each date, value and report_id from original reports in this turn. Never use the answer itself as evidence. Otherwise make no call. No text or other actions."})
		record(RunEvent{Phase: "model", Count: round + 1})
		reviewCtx := context.WithValue(ctx, streamContext{}, false)
		reviewBehavior := *behavior
		reviewBehavior.ModelRetries = 0
		_, calls, _, err := s.generate(reviewCtx, config, key, prompt, []tool{milestoneTool()}, &reviewBehavior, turn, round+1, record, nil)
		if err == nil && len(calls) == 1 && calls[0].Name == "propose_milestone" {
			state := "failed"
			if fixed := s.completeCheckin(ctx, p, c, card, turn.Links, gaps, calls[0].Arguments); fixed != nil {
				*card = *fixed
				state = "prepared"
			}
			turn.Trace = append(turn.Trace, Trace{calls[0].Name, state, time.Now().UTC()})
			event := RunEvent{Phase: "tool", Count: round + 1, Tool: calls[0].Name, State: state}
			if state == "prepared" {
				n := len(c.Observations()) + len(gaps)
				event.Items = &n
			} else {
				event.Reason = "inconsistent"
			}
			record(event)
			if state == "prepared" {
				return
			}
		}
	}
	draft.UncoveredDates = dates
	card.Payload = mustJSON(draft)
}

func (s *Service) completeCheckin(ctx context.Context, p identity.Principal, original *workspace.MilestoneChange, card *Action, links []Link, gaps map[string]float64, raw string) *Action {
	var a ToolArgs
	if len(raw) > 20000 || json.Unmarshal([]byte(raw), &a) != nil || !reportMeasurements(a.Milestone) {
		return nil
	}
	c := a.Milestone
	if c.Action != "checkin" || c.ReportIDs != nil || c.ID != original.ID || c.Revision != original.Revision || len(c.Observations()) != len(gaps) {
		return nil
	}
	for _, pt := range c.Observations() {
		value, listed := gaps[pt.Date]
		if !listed || *pt.Value != value || pt.Todo != "" || !slices.ContainsFunc(links, func(l Link) bool { return l.URL == "/?report="+pt.Report }) {
			return nil
		}
	}
	_, fixed, _, err := s.milestoneTool(ctx, p, card.Kind, a, []Action{*card})
	if err != nil || fixed == nil || fixed.ID != card.ID {
		return nil
	}
	return fixed
}
