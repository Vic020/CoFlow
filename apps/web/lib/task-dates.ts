import {
  addDays,
  civilDay,
  validCivilDay,
  validSchedule,
  type Schedule,
} from "./calendar.ts";

import type { Occurrence, RepeatRule } from "./todo.ts";

export function planDates(
  start: string,
  end: string,
  mode: string,
  days: number[],
  custom: string,
) {
  if (!validCivilDay(start) || !validCivilDay(end) || start > end) return [];
  if (mode === "custom")
    return [...new Set(custom.split(/[,，\s]+/).filter(Boolean))].sort();
  const dates: string[] = [];
  const monday = addDays(
    start,
    -((new Date(start + "T12:00:00Z").getUTCDay() + 6) % 7),
  );
  for (
    let d = start;
    d <= end && dates.length <= 120 && validCivilDay(d);
    d = addDays(d, 1)
  ) {
    const wd = new Date(d + "T12:00:00Z").getUTCDay();
    const weekly = mode === "weekly" || mode === "biweekly";
    if (weekly && !days.length) break;
    if (
      (weekly && !days.includes(wd)) ||
      (mode === "biweekly" &&
        Math.floor((Date.parse(d) - Date.parse(monday)) / 604800000) % 2 ===
          1) ||
      (mode === "workday" && (wd === 0 || wd === 6)) ||
      (mode === "monthly" && start.slice(8) !== d.slice(8))
    )
      continue;
    dates.push(d);
    if (mode === "once") break;
  }
  return dates;
}

export const frequencies = {
  daily: "每天",
  workday: "工作日",
  weekly: "每周",
  biweekly: "每两周",
  monthly: "每月同日",
  custom: "指定日期",
};
export function taskDay(s?: Schedule | null, zone?: string) {
  return (
    s?.start_date ||
    (s?.start_at && validSchedule(s)
      ? civilDay(s.start_at, zone || s.timezone || "UTC")
      : "")
  );
}
export function taskLabel(
  t: { title: string; schedule?: Schedule | null; recurrence?: Occurrence },
  zone: string,
) {
  return t.recurrence
    ? t.title +
        " · " +
        (taskDay(t.schedule, zone) || t.recurrence.original) +
        " · #" +
        t.recurrence.index
    : t.title;
}
export function weekly(start: string): RepeatRule {
  return { frequency: "weekly", until: addDays(start, 27) };
}
export function repeatDates(s?: Schedule | null, r?: RepeatRule) {
  const d = taskDay(s);
  if (
    !r ||
    !validCivilDay(d) ||
    !validCivilDay(r.until) ||
    !validSchedule(s) ||
    r.until <= d ||
    Number(r.until.slice(0, 4)) - Number(d.slice(0, 4)) > 10
  )
    return [];
  const weekday = new Date(d + "T12:00Z").getUTCDay();
  const dates = planDates(
    d,
    r.until,
    r.frequency,
    r.weekdays?.length ? r.weekdays : [weekday],
    [d, ...(r.additional_dates || [])].join(","),
  );
  if (
    r.frequency === "custom" &&
    (!dates.every((v) => validCivilDay(v) && v <= r.until) ||
      dates.length !== 1 + (r.additional_dates || []).length)
  )
    return [];
  return dates.length >= 2 && dates.length <= 120 && dates[0] === d
    ? dates
    : [];
}
