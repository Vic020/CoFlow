"use client";
import { taskDay, taskLabel } from "@/lib/task-dates";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  Flag,
  Plus,
  Sparkles,
  ListChecks,
  FileText,
  BookOpen,
  GitBranch,
  Search,
  ChevronRight,
  Pencil,
  CalendarDays,
  CheckCircle2,
  Circle,
  ArrowUpRight,
  RefreshCw,
} from "lucide-react";
import { useI18n } from "./i18n-provider";
import { ContextDialog } from "./context-workspace";
import { blankContext, type ContextEntry } from "@/lib/context";
import { useAssistant } from "./assistant-provider";
import { useSharedFilters } from "./shared-filters";
import { Button } from "./ui/button";
import { PageLoading, LoadingStatus } from "./ui/loading-status";
import { MilestoneEditor, type Edit } from "./milestone-editor";
import { civilDay, addDays } from "@/lib/calendar";
import { request, type Meta } from "@/lib/types";
import {
  actions,
  kinds,
  states,
  totals,
  metricProgress,
  metricScale,
  trend,
  type Milestone,
  type Ref,
  type Change,
} from "@/lib/milestone";
import { publicDemo } from "@/lib/runtime";
import { BoardStats, MilestoneCard, Progress } from "./milestone-board";
import { Markdown } from "./markdown";

function usePlans(project: string, id = "") {
  const [snapshot, set] = useState<{ key: string; data: Milestone[] }>(),
    [error, fail] = useState(""),
    [loading, wait] = useState(true),
    [rev, tick] = useState(0);
  const key = new URLSearchParams({ project, id }).toString();
  function refresh() {
    tick((x) => x + 1);
  }
  useEffect(() => {
    const focus = () => {
      if (!document.hidden) refresh();
    };
    window.addEventListener("focus", focus);
    window.addEventListener("coflow:assistant-change", refresh);
    return () => {
      window.removeEventListener("focus", focus);
      window.removeEventListener("coflow:assistant-change", refresh);
    };
  }, []);
  useEffect(() => {
    let valid = true;
    wait(true);
    fail("");
    if (publicDemo) {
      set({ key, data: [] });
      wait(false);
      return;
    }
    request<{ items: Milestone[] }>("/milestones?" + key)
      .then((r) => {
        if (valid) set({ key, data: r.items });
      })
      .catch((e) => {
        if (valid) fail(e.message);
      })
      .finally(() => {
        if (valid) wait(false);
      });
    return () => {
      valid = false;
    };
  }, [key, rev]);
  return {
    items: snapshot?.key === key ? snapshot.data : null,
    refresh,
    error,
    loading,
  };
}
function useLabels() {
  const { t, date, locale } = useI18n();
  const fmt = (d: string) =>
    d
      ? date(d + "T12:00:00Z", {
          month: "short",
          day: "numeric",
          timeZone: "UTC",
        })
      : "—";
  const num = (n: number) =>
    new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(n);
  return { t, date, fmt, num };
}
function MilestoneTrend({
  m,
  from,
  to,
}: {
  m: Milestone;
  from: string;
  to: string;
}) {
  const { t, fmt, num } = useLabels();
  const { timeZone } = useI18n();
  const ai = useAssistant();
  const [span, set] = useState(7);
  const [page, setPage] = useState(0);
  const a = from < m.start ? m.start : from,
    b = to > m.end ? m.end : to;
  const pageDays = span * 52;
  const maxPage = Math.max(
    0,
    Math.floor((Date.parse(b) - Date.parse(a)) / (86400000 * pageDays)),
  );
  const currentPage = Math.min(maxPage, page);
  const first = addDays(a, currentPage * pageDays),
    lastDay = addDays(first, pageDays - 1);
  const rows = trend(m, first, lastDay < b ? lastDay : b, span, timeZone);
  const last = rows.filter((r) => r.points).slice(-2);
  return (
    <div className="ms-trend">
      <div className="ms-bar">
        <strong>
          {m.metric || t("执行进度")} · {t("周期回顾")}
        </strong>
        <div className="segmented">
          {[1, 7, 14].map((v) => (
            <button
              key={v}
              className={span === v ? "active" : ""}
              onClick={() => {
                set(v);
                setPage(0);
              }}
            >
              {v === 1 ? t("1 天") : t("{n} 天", { n: v })}
            </button>
          ))}
        </div>
      </div>
      {maxPage > 0 && (
        <div className="ms-bar">
          <Button
            variant="outline"
            size="sm"
            disabled={!currentPage}
            onClick={() => setPage(currentPage - 1)}
          >
            {t("上一页")}
          </Button>
          <span>
            {currentPage + 1} / {maxPage + 1}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={currentPage >= maxPage}
            onClick={() => setPage(currentPage + 1)}
          >
            {t("下一页")}
          </Button>
        </div>
      )}
      <div className="ms-chart">
        {rows.map((r) => (
          <div className="ms-chart-item" key={r.start}>
            <b>{r.points ? num(r.amount) : "—"}</b>
            <span>
              <i
                style={{
                  height:
                    (r.points
                      ? Math.max(
                          4,
                          Math.min(
                            100,
                            100 *
                              (m.metric
                                ? metricScale(m, r.amount).ratio
                                : r.done / (r.total || 1)),
                          ),
                        )
                      : 0) + "%",
                }}
              />
            </span>
            <small>{fmt(r.start)}</small>
          </div>
        ))}
      </div>
      <div className="ms-scroll">
        <table>
          <thead>
            <tr>
              <th>{t("周期")}</th>
              <th>{t("排期任务完成")}</th>
              <th>Timeline</th>
              <th>{m.metric || t("已完成")}</th>
              <th>Data</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.start}>
                <td>
                  {fmt(r.start)} – {fmt(r.end)}
                </td>
                <td>
                  {r.done} / {r.total}
                </td>
                <td>{r.reports}</td>
                <td>{r.points ? num(r.amount) + " " + m.unit : "—"}</td>
                <td>
                  <Link href={dataHref(m, r.start, r.end)}>
                    {t("查看数据")} ↗
                  </Link>
                  <button
                    className="ms-link"
                    style={{ marginLeft: 12 }}
                    onClick={() => {
                      ai.newConversation();
                      ai.setInput(
                        t(
                          "汇总关联简报、任务和指标。对比上个周期，说明差距原因、证据和下一步建议。",
                        ) +
                          "\n" +
                          m.title +
                          " · " +
                          r.start +
                          " – " +
                          r.end +
                          "\nmilestone_id=" +
                          m.id +
                          "\nproject_id=" +
                          m.project_id,
                      );
                      ai.setPanel(true);
                    }}
                  >
                    {t("复盘本期")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length ? (
        <small>{t("当前时间范围没有交集")}</small>
      ) : (
        <small>
          {m.metric
            ? last.length === 2
              ? t("较上个有记录周期变化 {value}", {
                  value: num(last[1].amount - last[0].amount) + " " + m.unit,
                })
              : t("缺失数值显示为横线，不计为零")
            : t("周期任务按期次统计，其他任务按排期开始日统计")}
        </small>
      )}
    </div>
  );
}
function dataHref(m: Milestone, start: string, end: string) {
  return (
    "/statistics?" +
    new URLSearchParams({
      filters: "1",
      project: m.project_id,
      milestone: m.id,
      from: start,
      to: addDays(end, 1),
    })
  );
}
export function MilestoneData({
  id,
  project,
  from,
  to,
}: {
  id: string;
  project: string;
  from: string;
  to: string;
}) {
  const { items, error } = usePlans(project, id),
    { t } = useI18n(),
    m = items?.[0];
  return m ? (
    <section className="ms-data">
      <Link
        href={"/milestone?id=" + m.id + "&filters=1&project=" + m.project_id}
      >
        Milestone · {m.title} ↗
      </Link>
      <Progress m={m} />
      <MilestoneTrend m={m} from={from} to={addDays(to, -1)} />
    </section>
  ) : error ? (
    <small role="alert">{t(error)}</small>
  ) : (
    <PageLoading variant="list" />
  );
}
function taskTitle(r: Ref, m: Milestone) {
  return r.title.startsWith(m.title + " · ")
    ? r.title.slice(m.title.length + 3).replace(/ · #\d+$/, "")
    : r.title;
}

function ScheduleBlock({
  m,
  cal,
}: {
  m: Milestone;
  cal: (mode: string, day?: string) => string;
}) {
  const { t, fmt } = useLabels();
  const { timeZone } = useI18n();
  const scheduled = [
    ...m.todos
      .filter((v) => !v.archived && v.schedule)
      .map((r) => ({ r, event: false })),
    ...m.events.map((r) => ({ r, event: true })),
  ]
    .map(({ r, event }) => {
      const start = taskDay(r.schedule, timeZone);
      const end =
        r.schedule?.end_date ||
        (r.schedule?.end_at
          ? civilDay(new Date(Date.parse(r.schedule.end_at) - 1), timeZone)
          : start);
      return { r, event, start, end };
    })
    .sort((a, b) => (a.start || "z").localeCompare(b.start || "z"));
  // Include linked work that extends outside the milestone date range.
  const first =
    scheduled[0]?.start && scheduled[0].start < m.start
      ? scheduled[0].start
      : m.start;
  const last = scheduled.reduce((d, v) => (v.end > d ? v.end : d), m.end);
  const offset = (day: string) =>
    (100 * (Date.parse(day) - Date.parse(first))) /
    (Date.parse(last) - Date.parse(first) + 86400000);
  return (
    <section className="ms-block">
      <div className="ms-bar">
        <h3>
          <CalendarDays size={16} />
          {t("排期")} <small>{scheduled.length}</small>
        </h3>
        <div className="ms-tools">
          <Link href={cal("schedule")}>Calendar ↗</Link>
          <Link href={cal("gantt")}>{t("甘特")} ↗</Link>
        </div>
      </div>
      <div className="ms-records">
        {scheduled.map(({ r, event, start, end }) => (
          <Link
            key={(event ? "event-" : "task-") + r.id}
            className="ms-slot"
            href={
              event
                ? cal("schedule", start || m.start) + "&event=" + r.id
                : cal("gantt", start)
            }
          >
            <span>
              {event ? r.title : taskTitle(r, m)}
              {r.recurrence && " · #" + r.recurrence.index}
            </span>
            <small>
              {start
                ? fmt(start) + (start !== end ? " – " + fmt(end) : "")
                : t("待排期")}
            </small>
            {start && (
              <span className="ms-slot-track">
                <i
                  style={{
                    left: offset(start) + "%",
                    right: 100 - offset(addDays(end, 1)) + "%",
                  }}
                />
              </span>
            )}
          </Link>
        ))}
        {!scheduled.length && <p className="ms-empty">{t("暂无排期")}</p>}
      </div>
    </section>
  );
}

function TaskLink({ r, m }: { r: Ref; m: Milestone }) {
  const { t, fmt } = useLabels();
  const { timeZone } = useI18n();
  return (
    <Link
      href={"/todo?filters=1&project=" + m.project_id + "&todo=" + r.id}
      className="ms-task"
    >
      {r.done ? (
        <CheckCircle2 size={15} className="is-done" />
      ) : (
        <Circle size={15} />
      )}
      <span>{taskTitle(r, m)}</span>
      {r.recurrence && (
        <small className="repeat-chip">↻ #{r.recurrence.index}</small>
      )}
      {(r.archived || r.done) && r.schedule && (
        <small>{fmt(taskDay(r.schedule, timeZone))}</small>
      )}
      <small>
        {r.archived
          ? t("已归档")
          : r.done
            ? t("已完成")
            : r.schedule
              ? fmt(taskDay(r.schedule, timeZone))
              : t("待排期")}
      </small>
      <ChevronRight size={14} />
    </Link>
  );
}
function Detail({
  meta,
  m,
  edit,
  ask,
}: {
  meta: Meta;
  m: Milestone;
  edit: (v: Edit) => void;
  ask: (v: string) => void;
}) {
  const { t, date, fmt, num } = useLabels(),
    { timeZone } = useI18n();
  const [draft, setDraft] = useState<ContextEntry | null>(null);
  const can = m.editable && m.status === "active",
    today = civilDay(new Date(), timeZone);
  const members = (id: string) =>
    meta.members.find((u) => u.id === id)?.name || t("未分配");
  const ids = new Map(m.todos.map((x) => [x.id, x]));
  const { done, total } = totals(m);
  const late = m.todos.filter(
    (x) => !x.done && !x.archived && x.due_date && x.due_date < today,
  ).length;
  const cal = (mode: string, day = m.start) =>
    "/calendar?" +
    new URLSearchParams({
      filters: "1",
      project: m.project_id,
      mode,
      date: day,
      milestone: m.id,
    });
  const links = (list: Ref[], path: string) =>
    list.map((x) => (
      <Link className="ms-task" key={x.id} href={path + x.id}>
        <span>{x.title}</span>
        <ArrowUpRight size={15} />
      </Link>
    ));
  const stamp = m.history.at(-1)?.at;
  const until = today < m.start ? m.start : today > m.end ? m.end : today;
  const ordered = [...(m.todo_ids || [])]
    .map((id) => ids.get(id))
    .filter((v): v is Ref => !!v)
    .sort((a, b) =>
      (taskDay(a.schedule, timeZone) || "z").localeCompare(
        taskDay(b.schedule, timeZone) || "z",
      ),
    );
  return (
    <div className="ms-detail">
      <div className="ms-bar ms-detail-head">
        <span className="ms-meta">
          {[m.domain, members(m.assignee_id)].filter(Boolean).join(" · ")}
          {late > 0 && (
            <strong> · {t("{count} 项逾期", { count: late })}</strong>
          )}
        </span>
        <div className="ms-tools">
          {can && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => edit({ action: "edit", m })}
            >
              <Pencil size={14} />
              {t("编辑")}
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              ask(
                t(
                  "读取这项里程碑和关联任务、简报与 Context。用 Data 比较最近两个周期，核对目标差距、遗漏和风险，提出可执行的改进及下一轮排期草稿。",
                ),
              )
            }
          >
            <Sparkles size={14} />
            {t("AI 复盘")}
          </Button>
          {can && (
            <button
              className="ms-link ms-tools"
              onClick={() =>
                ask(
                  t(
                    "检查里程碑、当前各期 Todo 和 Timeline，核对指标来源，针对未完成项拟定推进方案和必要的进展记录或改期，提交我确认。",
                  ),
                )
              }
            >
              <Sparkles size={14} />
              {t("AI 推进")}
            </button>
          )}
        </div>
      </div>
      <section className="ms-block">
        <div className="ms-bar">
          <h3>
            <ListChecks size={16} />
            Todo{" "}
            <small>
              {done} / {total}
            </small>
          </h3>
          {can && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => edit({ action: "edit", m, bind: true })}
            >
              <Plus size={14} />
              {t("绑定任务与期次")}
            </Button>
          )}
        </div>
        <div className="ms-records">
          {ordered.map((r) => (
            <TaskLink key={r.id} m={m} r={r} />
          ))}
          {!m.periods.length && !m.todos.length && (
            <p className="ms-empty">
              {t("尚未绑定任务")} ·{" "}
              <Link
                href={
                  "/todo?filters=1&project=" +
                  m.project_id +
                  "&repeat=" +
                  m.start
                }
              >
                {t("创建周期任务")} ↗
              </Link>
            </p>
          )}
          {m.periods.map((p, i) => {
            const tasks = p.tasks
              .map((id) => ids.get(id))
              .filter((x): x is Ref => !!x);
            return (
              <details
                className="ms-period"
                key={p.original}
                open={!p.skipped && i === 0}
              >
                <summary>
                  <span>
                    {t("第 {n} 期", { n: i + 1 })} · {fmt(p.date)}{" "}
                    {p.date !== p.original && (
                      <small>
                        {t("原定")} {fmt(p.original)}
                      </small>
                    )}
                  </span>
                  <small>
                    {p.skipped
                      ? t("已跳过")
                      : tasks.filter((x) => x.done).length +
                        " / " +
                        tasks.length}
                  </small>
                </summary>
                {tasks.map((r) => (
                  <TaskLink key={r.id} r={r} m={m} />
                ))}
                <div className="ms-tools">
                  <Link href={cal("gantt", p.date)}>{t("甘特")} ↗</Link>
                  {can &&
                    (p.skipped ? ["restore"] : ["move", "skip"]).map(
                      (action) => (
                        <button
                          className="ms-link"
                          key={action}
                          onClick={() => edit({ action, m, period: p })}
                        >
                          {t(actions[action])}
                        </button>
                      ),
                    )}
                </div>
              </details>
            );
          })}
        </div>
      </section>
      <ScheduleBlock m={m} cal={cal} />
      <section className="ms-block">
        <div className="ms-bar">
          <h3>
            <FileText size={16} />
            Timeline
          </h3>
          <Link
            href={dataHref(
              m,
              addDays(until, -27) < m.start ? m.start : addDays(until, -27),
              until,
            )}
          >
            Data ↗
          </Link>
        </div>
        <div className="ms-records">
          {m.points
            .slice()
            .reverse()
            .map((p, i) => (
              <div className="ms-entry" key={i}>
                <small>{p.date}</small>{" "}
                <b>{p.value != null ? num(p.value) + " " + m.unit : ""}</b>{" "}
                {p.note}{" "}
                {p.todo_id && ids.has(p.todo_id) && (
                  <Link href={"/todo?todo=" + p.todo_id}>
                    {taskLabel(ids.get(p.todo_id)!, timeZone)} ↗{" "}
                  </Link>
                )}
                {p.report_id && (
                  <Link href={"/?report=" + p.report_id}>
                    {t("查看简报")} ↗
                  </Link>
                )}
              </div>
            ))}
          {links(m.reports, "/?report=")}
          {!m.reports.length && !m.points.length && (
            <p className="ms-empty">{t("尚未记录进展")}</p>
          )}
        </div>
      </section>
      <section className="ms-block">
        <div className="ms-bar">
          <h3>
            <BookOpen size={16} />
            Context
          </h3>
          <div className="ms-tools">
            {can && m.changelog.trim() && (
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  setDraft({
                    ...blankContext(),
                    kind: "document",
                    title: [m.version, m.title].filter(Boolean).join(" · "),
                    body: m.changelog,
                    project_id: m.project_id,
                    domains: m.domain ? [m.domain] : [],
                    sources: [
                      ...m.reports.map((r) => ({
                        kind: "report" as const,
                        id: r.id,
                        revision: "",
                        quote: "",
                      })),
                      ...m.todos
                        .filter((r) => r.done && !r.archived)
                        .map((r) => ({
                          kind: "todo" as const,
                          id: r.id,
                          revision: String(r.revision),
                          quote: "",
                        })),
                    ].slice(0, 20),
                  })
                }
              >
                {t("从变更创建 Context")}
              </Button>
            )}
            <Link href={"/context?filters=1&project=" + m.project_id}>
              {t("团队知识")} ↗
            </Link>
          </div>
        </div>
        <div className="ms-records">
          {draft && (
            <ContextDialog
              meta={meta}
              initial={draft}
              capture
              opening={false}
              onOpen={(id) => {
                setDraft(null);
                window.location.assign(
                  "/context?context=" + encodeURIComponent(id),
                );
              }}
              onClose={() => setDraft(null)}
              onSaved={(doc) => {
                setDraft(null);
                if (
                  doc.project_id === m.project_id &&
                  doc.visibility === "team" &&
                  !m.context_ids?.includes(doc.id)
                )
                  edit({ action: "edit", m, context: doc.id });
              }}
            />
          )}
          {links(m.contexts, "/context?context=")}
          {!m.contexts.length && (
            <p className="ms-empty">{t("尚未关联 Context")}</p>
          )}
        </div>
      </section>
      <section className="ms-block">
        <div className="ms-bar">
          <h3>
            <GitBranch size={16} />
            Changelog
          </h3>
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              ask(
                t(
                  "核对关联任务和简报，整理已交付变更，拟定 Changelog 更新和带来源的团队 Context 文档。",
                ),
              )
            }
          >
            <Sparkles size={14} />
            {t("整理变更")}
          </Button>
        </div>
        <div className="ms-records">
          {m.changelog ? (
            <Markdown>{m.changelog}</Markdown>
          ) : (
            <small>{t("尚未记录变更")}</small>
          )}
        </div>
      </section>
      <details className="ms-block">
        <summary>{t("进展与数据")}</summary>
        {m.metric && (
          <small>
            {t(m.aggregate === "sum" ? "基线加累计增量" : "取最新值")} ·{" "}
            {t("目标差距")} {num(Math.max(0, metricProgress(m).gap))} {m.unit}
          </small>
        )}
        <MilestoneTrend m={m} from={m.start} to={m.end} />
      </details>
      <details className="ms-block">
        <summary>
          {t("历史")} <small>{m.history.length}</small>
        </summary>
        <div className="ms-records">
          {m.history
            .slice()
            .reverse()
            .map((h, i) => (
              <div className="ms-entry" key={i}>
                <small>
                  {date(h.at, { dateStyle: "medium", timeStyle: "short" })} ·{" "}
                  {members(h.actor)} {h.agent}
                </small>
                <strong>{t(actions[h.change.action])}</strong>
                <ChangeSummary change={h.change} />
              </div>
            ))}
        </div>
      </details>
      <div className="ms-bar ms-bottom">
        <small>
          {stamp && date(stamp, { dateStyle: "medium", timeStyle: "short" })}
        </small>
        {m.editable && (
          <div className="ms-tools">
            {(m.status === "active"
              ? ["finish", "archive"]
              : m.status === "done"
                ? ["reopen", "archive"]
                : ["reopen"]
            ).map((action) => (
              <button
                key={action}
                className="ms-link"
                onClick={() => edit({ action, m })}
              >
                {t(actions[action])}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
export function ChangeSummary({
  change: c,
  recorded,
}: {
  change: Change;
  recorded?: number;
}) {
  const { t, date, locale } = useI18n(),
    s = c.spec,
    points = c.points ?? (c.point ? [c.point] : []);
  return (
    <div className="ms-summary">
      {s && (
        <>
          <p>
            {s.title} {s.version} · {s.domain} {s.start} — {s.end}
          </p>
          {s.metric && (
            <p>
              {s.metric} {s.baseline} → {s.target} {s.unit} ·{" "}
              {t(s.aggregate === "sum" ? "基线加累计增量" : "取最新值")}
            </p>
          )}
          <p>{s.changelog}</p>
          {(
            [
              ["Todo", s.todo_ids, "/todo?todo="],
              ["Timeline", s.report_ids, "/?report="],
              ["Calendar", s.event_ids, "/calendar?mode=schedule&event="],
              ["Context", s.context_ids, "/context?context="],
            ] as const
          ).map(([label, ids, base]) =>
            ids?.length ? (
              <div key={label} className="ms-tools">
                {label}
                {ids.map((id, i) => (
                  <Link key={id} href={base + encodeURIComponent(id)}>
                    #{i + 1} ↗
                  </Link>
                ))}
              </div>
            ) : null,
          )}
        </>
      )}
      {c.plan && (
        <>
          <p>
            {t("共 {n} 期，将创建 {count} 项任务", {
              n: c.plan.dates.length,
              count: c.plan.steps.length * c.plan.dates.length,
            })}{" "}
            · {c.plan.dates.join(", ")}
          </p>
          <p>
            {c.plan.steps
              .map((v) => v.title + " (" + (v.offset || 0) + ")")
              .join(" / ")}
          </p>
        </>
      )}
      {points.length > 0 && (
        <>
          <strong>
            {recorded == null
              ? t("进展记录共 {count} 条", { count: points.length })
              : t("已写入 {count} 条进展", { count: recorded })}
          </strong>
          <ul className="ms-checkins">
            {points.map((pt, index) => (
              <li key={index}>
                <time dateTime={pt.date}>
                  {date(pt.date + "T12:00:00Z", {
                    dateStyle: "medium",
                    timeZone: "UTC",
                  })}
                </time>
                {pt.value != null && (
                  <b>
                    {pt.value.toLocaleString(locale, {
                      maximumSignificantDigits: 21,
                    })}
                  </b>
                )}
                {pt.report_id && (
                  <Link href={"/?report=" + encodeURIComponent(pt.report_id)}>
                    Timeline ↗
                  </Link>
                )}
                {pt.todo_id && (
                  <Link href={"/todo?todo=" + encodeURIComponent(pt.todo_id)}>
                    Todo ↗
                  </Link>
                )}
                {pt.note && <p>{pt.note}</p>}
              </li>
            ))}
          </ul>
        </>
      )}
      {c.original && (
        <p>
          {c.original} {c.date && " → " + c.date}{" "}
          {c.future && t("本期及以后，保留已改期期次")}
        </p>
      )}
    </div>
  );
}

export function MilestoneLink({
  kind,
  id,
  project,
  at,
}: {
  kind: "report" | "todo" | "event";
  id: string;
  project: string;
  at?: string;
}) {
  const { t, timeZone } = useI18n();
  const [refs, setRefs] = useState<{ key: string; items: Ref[] }>();
  const key = new URLSearchParams({ project, kind, id }).toString();
  useEffect(() => {
    if (publicDemo || !id || !project) return;
    let alive = true;
    request<{ items: Ref[] }>("/milestones/links?" + key)
      .then((r) => {
        if (alive) setRefs({ key, items: r.items });
      })
      .catch(() => {
        if (alive) setRefs(undefined);
      });
    return () => {
      alive = false;
    };
  }, [key]);
  if (publicDemo || !project) return null;
  const linked = refs?.key === key ? refs.items : [];
  const href =
    "/milestone?filters=1&project=" +
    project +
    "&" +
    kind +
    "=" +
    id +
    (at ? "&date=" + civilDay(at, timeZone) : "");
  return (
    <div className="ms-tools ms-back">
      <Flag size={14} />{" "}
      {linked.map((v) => (
        <Link
          key={v.id}
          href={"/milestone?filters=1&project=" + project + "&id=" + v.id}
        >
          {v.title}
        </Link>
      ))}{" "}
      <Link href={href}>
        {t(kind !== "report" ? "关联里程碑" : "推进里程碑")} ↗
      </Link>
    </div>
  );
}
export function MilestoneWorkspace({ meta }: { meta: Meta }) {
  const { t } = useLabels(),
    ai = useAssistant(),
    router = useRouter(),
    search = useSearchParams(),
    shared = useSharedFilters();
  const { project, domain, member } = shared.filters;
  const [header, target] = useState<HTMLElement | null>(null),
    [edit, set] = useState<Edit | null>(() =>
      search.get("new") === "campaign"
        ? {
            action: "create",
            kind: "campaign",
            day: search.get("date") || undefined,
          }
        : null,
    ),
    [q, find] = useState("");
  const { items, error, loading, refresh } = usePlans(project);
  const report = search.get("report") || "",
    todo = search.get("todo") || "",
    event = search.get("event") || "",
    id = search.get("id") || "";
  useEffect(() => target(document.getElementById("ms-header-actions")), []);
  const expanded = search.getAll("id");
  const status =
    items?.find((m) => m.id === id)?.status || search.get("status") || "active";
  const list =
    items?.filter(
      (m) =>
        (!domain || m.domain === domain) &&
        (!member || m.assignee_id === member) &&
        (!q ||
          [m.title, m.version, m.metric]
            .join(" ")
            .toLowerCase()
            .includes(q.trim().toLowerCase())) &&
        m.status === status,
    ) || [];
  function go(ids: string[], nextStatus = status, clear = false) {
    const params = new URLSearchParams(search.toString());
    params.delete("id");
    for (const mid of ids) params.append("id", mid);
    if (nextStatus === "active") params.delete("status");
    else params.set("status", nextStatus);
    if (clear) {
      for (const key of ["todo", "event", "new", "date", "report"])
        params.delete(key);
    }
    router.push(shared.href("/milestone?" + params), { scroll: false });
  }
  function ask(text: string, m?: Milestone) {
    ai.newConversation();
    ai.setInput(
      text +
        "\n" +
        (m ? m.title + " · milestone_id=" + m.id + "\n" : "") +
        "project_id=" +
        (m?.project_id || project),
    );
    ai.setPanel(true);
  }
  function cardAction(m: Milestone) {
    if (!m.editable || m.status !== "active") return null;
    if (
      (event || todo) &&
      (event ? m.events : m.todos).some((r) => r.id === (event || todo))
    )
      return <span className="ms-meta">{t("已关联")}</span>;
    if (event || todo)
      return (
        <Button
          size="sm"
          onClick={() => set({ action: "edit", m, todo, event })}
        >
          {t(event ? "关联当前节点" : "关联当前任务")}
        </Button>
      );
    return (
      <Button
        variant={report ? "default" : "ghost"}
        size="sm"
        onClick={() =>
          set({
            action: "checkin",
            m,
            report,
            day: search.get("date") || undefined,
          })
        }
      >
        <Plus size={14} />
        {t(report ? "用当前简报记录进展" : "记录进展")}
      </Button>
    );
  }
  if (publicDemo) return <p>{t("请在团队空间使用里程碑")}</p>;
  return (
    <section className="ms-workspace">
      {header &&
        createPortal(
          <>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                ask(
                  t(
                    "读取当前项目的任务、简报和日历，按日期绑定已有任务或具体期次，拟定里程碑和验收目标。只为明确要求重复的任务设置周期，提交我确认。",
                  ),
                )
              }
            >
              <Sparkles size={14} />
              {t("AI 制定")}
            </Button>
            <Button
              size="sm"
              onClick={() => set({ action: "create", todo, report, event })}
            >
              <Plus size={14} />
              {t("新建里程碑")}
            </Button>
          </>,
          header,
        )}
      <div className="ms-layout">
        <div className="ms-toolbar">
          <LoadingStatus active={loading && !!items} />
          <div className="ms-filters" role="group" aria-label={t("状态")}>
            {Object.entries(states).map(([k, v]) => (
              <button
                key={k}
                aria-pressed={k === status}
                onClick={() => go([], k)}
              >
                {t(v)}
              </button>
            ))}
          </div>
          <label className="ms-search">
            <Search size={15} />
            <input
              type="search"
              aria-label={t("搜索名称、版本或指标")}
              placeholder={t("搜索名称、版本或指标")}
              value={q}
              onChange={(e) => find(e.target.value)}
            />
          </label>
          <Button
            variant="ghost"
            size="sm"
            onClick={refresh}
            aria-label={t("刷新")}
          >
            <RefreshCw size={15} />
          </Button>
        </div>
        {error && (
          <div role="alert" className="error-text">
            {t(error)} <button onClick={refresh}>{t("重试")}</button>
          </div>
        )}
        {!items ? (
          loading && <PageLoading variant="board" />
        ) : list.length ? (
          <>
            <BoardStats list={list} />
            <div className="ms-wall">
              {list.map((m) => {
                const open = expanded.includes(m.id);
                return (
                  <MilestoneCard
                    key={m.id}
                    m={m}
                    expanded={open}
                    revealOnMount={m.id === id}
                    project={
                      !project
                        ? meta.projects.find((p) => p.id === m.project_id)?.name
                        : undefined
                    }
                    toggle={() =>
                      go(
                        open
                          ? expanded.filter((v) => v !== m.id)
                          : [m.id, ...expanded],
                      )
                    }
                    actions={cardAction(m)}
                  >
                    <Detail
                      m={m}
                      meta={meta}
                      edit={set}
                      ask={(text) => ask(text, m)}
                    />
                  </MilestoneCard>
                );
              })}
            </div>
          </>
        ) : (
          <div className="ms-blank">
            <Flag size={28} />
            <h2>
              {t(q || status !== "active" ? "暂无匹配记录" : "规划下一次交付")}
            </h2>
            <div className="ms-types">
              {Object.entries(kinds).map(([key, v]) => (
                <button
                  key={key}
                  onClick={() =>
                    set({
                      action: "create",
                      todo,
                      event,
                      report,
                      kind: key as Milestone["kind"],
                    })
                  }
                >
                  <span>
                    {t(v)}
                    <small style={{ display: "block", marginTop: 4 }}>
                      {t(
                        key === "release"
                          ? "版本、排期与变更"
                          : key === "goal"
                            ? "实测值与目标差距"
                            : "重复任务与周期复盘",
                      )}
                    </small>
                  </span>
                  <Plus size={14} />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      {edit && (
        <MilestoneEditor
          edit={edit}
          project={project}
          meta={meta}
          onClose={() => {
            set(null);
            if (search.get("new")) go(expanded, status, true);
          }}
          onSave={(v) => {
            set(null);
            find("");
            if (
              (project && v.project_id !== project) ||
              (domain && domain !== v.domain) ||
              (member && member !== v.assignee_id)
            )
              router.push(
                "/milestone?filters=1&id=" + v.id + "&project=" + v.project_id,
              );
            else
              go(
                [
                  v.id,
                  ...(v.status === status
                    ? expanded.filter((mid) => mid !== v.id)
                    : []),
                ],
                v.status,
                true,
              );
            refresh();
          }}
        />
      )}
    </section>
  );
}
