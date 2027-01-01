import { addDays, validCivilDay, civilDay, monthShift } from "./calendar.ts";
import type { Schedule } from "./calendar.ts";
export type Ref = {
  recurrence?: import("./todo").Occurrence;
  id: string;
  title: string;
  revision?: number;
  schedule?: Schedule;
  due_date?: string;
  done?: boolean;
  archived?: boolean;
  assignee_id?: string;
  date?: string;
};
export type Sources = {
  todos: Ref[];
  reports: Ref[];
  events: Ref[];
  contexts: Ref[];
};
export type Spec = {
  domain: string;
  title: string;
  kind: "release" | "goal" | "campaign";
  project_id: string;
  assignee_id: string;
  start: string;
  end: string;
  version: string;
  changelog: string;
  metric: string;
  unit: string;
  baseline: number;
  target: number;
  aggregate: "latest" | "sum";
  todo_ids: string[];
  report_ids: string[];
  context_ids: string[];
  event_ids: string[];
};
export type Step = { title: string; offset: number; assignee_id: string };
export type Plan = { dates: string[]; steps: Step[] };
export type Point = {
  todo_id?: string;
  date: string;
  value: number | null;
  report_id: string;
  note: string;
};
export type Change = {
  edit_bindings?: boolean;
  action: string;
  id?: string;
  expected_revision?: number;
  spec?: Spec;
  plan?: Plan;
  point?: Point;
  points?: Point[];
  report_ids?: string[];
  original?: string;
  date?: string;
  future?: boolean;
  task_revisions?: Record<string, number>;
};
export type Period = {
  original: string;
  date: string;
  tasks: string[];
  steps: Step[];
  skipped: boolean;
};
export type Milestone = Spec &
  Sources & {
    id: string;
    revision: number;
    status: string;
    periods: Period[];
    editable: boolean;
    current: number;
    points: Point[];
    history: { actor: string; at: string; agent?: string; change: Change }[];
  };
export const actions: Record<string, string> = {
  create: "创建里程碑",
  edit: "编辑里程碑",
  plan: "添加周期排期",
  move: "调整期次",
  skip: "跳过本期",
  restore: "恢复本期",
  checkin: "记录进展",
  collect: "收集进展",
  finish: "完成里程碑",
  archive: "归档",
  reopen: "重新打开",
};
export const kinds = {
  release: "软件发版",
  goal: "指标目标",
  campaign: "运营动作",
};
export const states: Record<string, string> = {
  active: "进行中",
  done: "已完成",
  archived: "已归档",
};
export function newSpec(day: string, project: string, user: string): Spec {
  return {
    domain: "",
    title: "",
    kind: "release",
    start: day,
    end: addDays(day, 13),
    version: "",
    project_id: project,
    assignee_id: user,
    changelog: "",
    metric: "",
    unit: "",
    baseline: 0,
    target: 100,
    aggregate: "latest",
    todo_ids: [],
    context_ids: [],
    report_ids: [],
    event_ids: [],
  };
}
export function copySpec(m: Milestone): Spec {
  const spec = newSpec(m.start, m.project_id, m.assignee_id);
  return Object.fromEntries(
    Object.entries(spec).map(([key, value]) => [
      key,
      structuredClone(m[key as keyof Spec] ?? value),
    ]),
  ) as Spec;
}
export function totals(m: Milestone) {
  const tasks = m.todos.filter((t) => !t.archived),
    done = tasks.filter((t) => t.done).length;
  const ratio =
    m.metric && m.target !== m.baseline
      ? (m.current - m.baseline) / (m.target - m.baseline)
      : tasks.length
        ? done / tasks.length
        : 0;
  return { done, total: tasks.length, ratio };
}
// Absolute targets can include an existing base (e.g. 60 of 100 customers).
// Reductions and signed ranges use the change from the baseline instead.
export function metricScale(m: Milestone, value: number) {
  const absolute = m.target > m.baseline && m.baseline >= 0 && value >= 0;
  const delta = m.target - m.baseline;
  const ratio = absolute
    ? value / m.target
    : delta
      ? (value - m.baseline) / delta
      : 0;
  return { absolute, ratio };
}

export function metricProgress(m: Milestone) {
  const measured = m.points.some((p) => p.value != null);
  const delta = m.target - m.baseline;
  const gap = (m.target - m.current) * Math.sign(delta);
  return {
    measured,
    ...metricScale(m, m.current),
    gap,
    reached: measured && delta !== 0 && gap <= 0,
  };
}

export function boardStats(list: Milestone[]) {
  const tasks = new Map(
    list.flatMap((m) =>
      m.todos.filter((r) => !r.archived).map((r) => [r.id, r] as const),
    ),
  );
  const goals = list.filter((m) => m.metric);
  return {
    goals: goals.length,
    reached: goals.filter((m) => metricProgress(m).reached).length,
    tasks: tasks.size,
    done: [...tasks.values()].filter((r) => r.done).length,
    scheduled: [...tasks.values()].filter((r) => r.schedule).length,
  };
}

// Keep a calendar month together. Longer buckets stay aligned to the
// original start even when the focus changes or the year rolls over.
export function reviewWindow(
  start: string,
  end: string,
  focus: string,
  span: number,
) {
  if (end < start) return null;
  const day = focus < start ? start : focus > end ? end : focus;
  if (span === 1) {
    const first = monthShift(day, 0);
    const last = addDays(monthShift(day, 1), -1);
    return {
      day,
      first: first < start ? start : first,
      last: last > end ? end : last,
    };
  }
  const width = span * 8;
  const offset = (Date.parse(day) - Date.parse(start)) / 86400000;
  const first = addDays(start, width * Math.floor(offset / width));
  const last = addDays(first, width - 1);
  return { day, first, last: last > end ? end : last };
}

export function trend(
  m: Milestone,
  from: string,
  to: string,
  span: number,
  zone: string,
) {
  if (span < 1 || !Number.isInteger(span)) return [];
  const periods: {
    start: string;
    end: string;
    observations: Point[];
    publications: Ref[];
    tasks: Ref[];
  }[] = [];
  for (let start = from; start <= to && validCivilDay(start);) {
    const next = addDays(start, span);
    periods.push({
      start, end: next > to ? to : addDays(next, -1),
      observations: [], publications: [], tasks: [],
    });
    start = next;
  }

  // Bucket civil dates once. A publication may document several earlier days,
  // and a task belongs to its occurrence even when its schedule was moved.
  const origin = Date.parse(from);
  const period = (day: string) => day >= from && day <= to
    ? periods[Math.floor((Date.parse(day) - origin) / (86400000 * span))]
    : undefined;
  const occurrences = new Map(
    m.periods.flatMap((p) => p.tasks.map((id) => [id, p.date] as const)),
  );
  for (const task of m.todos) {
    if (task.archived) continue;
    const start = occurrences.get(task.id) || task.schedule?.start_date ||
      (task.schedule?.start_at ? civilDay(task.schedule.start_at, zone) : "");
    period(start)?.tasks.push(task);
  }
  for (const report of m.reports)
    if (report.date) period(civilDay(report.date, zone))?.publications.push(report);

  let current = m.baseline;
  const record = (value: number) => {
    current = m.aggregate === "sum" ? current + value : value;
  };
  for (const p of m.points) {
    if (p.date < from && p.value != null) record(p.value);
    else period(p.date)?.observations.push(p);
  }
  return periods.map((row) => {
    let points = 0;
    for (const p of row.observations) {
      if (p.value == null) continue;
      points++;
      record(p.value);
    }
    const done = row.tasks.filter((task) => task.done).length;
    return {
      ...row,
      amount: m.metric ? current : done,
      points: m.metric ? points : row.tasks.length,
      done,
      total: row.tasks.length,
      reports: row.publications.length,
    };
  });
}
