package workspace

import (
	"reflect"
	"testing"
)

func TestTodoRepeatDates(t *testing.T) {
	s := &Schedule{Kind: "date-range", StartDate: "2026-12-18", EndDate: "2026-12-18"}
	for _, c := range []struct {
		r    RepeatRule
		want []string
	}{
		{RepeatRule{Frequency: "weekly", Weekdays: []int{1, 5}, Until: "2026-12-25"}, []string{"2026-12-18", "2026-12-21", "2026-12-25"}},
		{RepeatRule{Frequency: "biweekly", Weekdays: []int{1, 5}, Until: "2027-01-01"}, []string{"2026-12-18", "2026-12-28", "2027-01-01"}},
		{RepeatRule{Frequency: "workday", Until: "2026-12-21"}, []string{"2026-12-18", "2026-12-21"}},
		{RepeatRule{Frequency: "custom", Additional: []string{"2026-12-22", "2026-12-26"}, Until: "2026-12-26"}, []string{"2026-12-18", "2026-12-22", "2026-12-26"}},
		{RepeatRule{Frequency: "custom", Additional: []string{"2026-12-22", "2026-12-22"}, Until: "2026-12-26"}, nil},
		{RepeatRule{Frequency: "weekly", Weekdays: []int{0}, Until: "2026-12-31"}, nil},
	} {
		dates, e := c.r.Dates(s)
		if !reflect.DeepEqual(dates, c.want) || (e != nil) != (c.want == nil) {
			t.Errorf("%+v got %v %v", c.r, dates, e)
		}
	}
}
func TestRecurrenceWallTime(t *testing.T) {
	s := Schedule{Kind: "time-range", StartAt: "2027-03-07T14:00:00Z", EndAt: "2027-03-07T15:00:00Z", Timezone: "America/New_York"}
	next, e := nextSchedule(s, 7)
	if e != nil || next.StartAt != "2027-03-14T13:00:00Z" || next.EndAt != "2027-03-14T14:00:00Z" {
		t.Fatalf("lost local time: %v %v", next, e)
	}
	s.StartAt = "2027-03-07T07:30:00Z"
	if _, e := nextSchedule(s, 7); e == nil {
		t.Fatal("accepted nonexistent 02:30")
	}
}
func TestRecoverTaskSeries(t *testing.T) {
	b := TodoBoard{Tasks: []Todo{{ID: "a"}, {ID: "b"}, {ID: "c"}}, Milestones: []Milestone{{Periods: []MilestonePeriod{
		{Original: "2026-12-10", Steps: []MilestoneStep{{Title: "Prep", Offset: -1}}, Tasks: []string{"a"}},
		{Original: "2026-12-17", Steps: []MilestoneStep{{Title: "Prep", Offset: -1}}, Tasks: []string{"b"}},
	}}, {Periods: []MilestonePeriod{{Original: "2026-12-18", Tasks: []string{"c"}, Steps: []MilestoneStep{{Title: "Prep"}}}}}}}
	b.recoverSeries()
	if b.Tasks[0].Recurrence.SeriesID != b.Tasks[1].Recurrence.SeriesID || b.Tasks[1].Recurrence.Original != "2026-12-16" || b.Tasks[2].Recurrence != nil {
		t.Fatal("unexpected grouping")
	}
}
