"use client";
import { useState } from "react";
import Link from "next/link";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Plus,
  Sparkles,
} from "lucide-react";
import { civilDay, addDays, calendarDays } from "@/lib/calendar";
import {
  metricScale,
  reviewWindow,
  trend,
  type Milestone,
} from "@/lib/milestone";
import { useI18n } from "./i18n-provider";
import { useAssistant } from "./assistant-provider";
import { Button } from "./ui/button";

type Row = ReturnType<typeof trend>[number];

export function dataHref(m: Milestone, start: string, end: string) {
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

export function MilestoneTrend({
  m,
  from,
  to,
  record,
  zone,
}: {
  m: Milestone;
  from: string;
  to: string;
  record?: (day: string) => void;
  zone?: string;
}) {
  const { t, locale, date, timeZone } = useI18n();
  const ai = useAssistant();
  const [span, setSpan] = useState(m.metric ? 1 : 7);
  const [selection, select] = useState("");
  const a = from < m.start ? m.start : from,
    b = to > m.end ? m.end : to;
  const today = civilDay(new Date(), zone || timeZone);
  const latest = m.points.findLast(
    (p) => p.value != null && p.date >= a && p.date <= b,
  );
  const range = reviewWindow(a, b, selection || latest?.date || today, span);
  if (!range) return <small>{t("当前时间范围没有交集")}</small>;

  const { day, first, last } = range;
  const rows = trend(m, first, last, span, zone || timeZone);
  const index = rows.findIndex((r) => r.start <= day && r.end >= day);
  const selected = rows[index];
  const prev = rows.slice(0, index).findLast((r) => r.points > 0);
  const daily = span === 1;
  const calendar = calendarDays(first, "month");
  const weekday = calendar.indexOf(first) % 7;
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  const compact = new Intl.NumberFormat(locale, {
    notation: "compact",
    maximumFractionDigits: 1,
  });
  const fmt = (iso: string) =>
    date(iso + "T12:00:00Z", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  const label = (r: Row) =>
    r.start === r.end ? fmt(r.start) : fmt(r.start) + " – " + fmt(r.end);
  const val = (n: number) =>
    number.format(n) + (m.unit === "%" ? "%" : m.unit ? " " + m.unit : "");
  const amount = (r: Row) => (r.points ? val(r.amount) : "—");
  const missing = m.metric ? t("尚无实测值") : t("暂无排期");
  const recorded = rows.filter((r) => r.points).length;
  const singleValue =
    daily && selected.observations.length === 1 && m.aggregate !== "sum";
  const reportNames = new Map(m.reports.map((r) => [r.id, r.title]));
  const taskNames = new Map(m.todos.map((r) => [r.id, r.title]));
  const otherReports = selected.publications.filter(
    (r) => !selected.observations.some((p) => p.report_id === r.id),
  );
  function recap(r: Row) {
    ai.newConversation();
    ai.setInput(
      [
        t(
          "汇总关联简报、任务和指标。对比上个周期，说明差距原因、证据和下一步建议。",
        ),
        m.title + " · " + r.start + " – " + r.end,
        "milestone_id=" + m.id,
        "project_id=" + m.project_id,
        "timezone=" + (zone || timeZone),
      ].join("\n"),
    );
    ai.setPanel(true);
  }
  return (
    <div className="ms-trend">
      <div className="ms-bar">
        <strong>{m.metric || t("执行进度")}</strong>
        <div className="segmented" role="group" aria-label={t("周期回顾")}>
          {[1, 7, 14].map((v) => (
            <button
              key={v}
              className={span === v ? "active" : ""}
              aria-pressed={span === v}
              onClick={() => setSpan(v)}
            >
              {v === 1 ? t("1 天") : t("{n} 天", { n: v })}
            </button>
          ))}
        </div>
      </div>
      <div className="ms-review-body">
        <div>
          <div className="ms-range">
            <CalendarDays size={15} />
            <strong>
              {daily
                ? date(day + "T12:00:00Z", {
                    year: "numeric",
                    month: "long",
                    timeZone: "UTC",
                  })
                : first + " – " + last}
            </strong>
            {(first > a || last < b) && (
              <>
                <button
                  aria-label={t("上一页")}
                  disabled={first <= a}
                  onClick={() => select(addDays(first, -1))}
                >
                  <ChevronLeft size={15} />
                </button>
                <button
                  aria-label={t("下一页")}
                  disabled={last >= b}
                  onClick={() => select(addDays(last, 1))}
                >
                  <ChevronRight size={15} />
                </button>
              </>
            )}
          </div>
          <div
            className={daily ? "ms-month" : "ms-chart"}
            role="group"
            aria-label={t("周期回顾")}
          >
            {daily &&
              calendar.slice(0, 7).map((d) => (
                <span key={d}>
                  {date(d + "T12:00:00Z", {
                    weekday: "short",
                    timeZone: "UTC",
                  })}
                </span>
              ))}
            {rows.map((r, i) => {
              const ratio = m.metric
                ? metricScale(m, r.amount).ratio
                : r.done / (r.total || 1);
              const fill =
                (r.points ? Math.max(0, Math.min(100, ratio * 100)) : 0) + "%";
              const display = r.points ? number.format(r.amount) : "—";
              const title =
                (daily ? r.start : label(r)) +
                " · " +
                (r.points ? amount(r) : missing);
              return (
                <button
                  key={r.start}
                  className="ms-period-cell"
                  data-date={r.start}
                  data-empty={!r.points}
                  style={
                    daily && !i ? { gridColumnStart: weekday + 1 } : undefined
                  }
                  title={title}
                  aria-label={title}
                  aria-pressed={r === selected}
                  aria-current={daily && r.start === today ? "date" : undefined}
                  onClick={() => select(r.start)}
                >
                  <time dateTime={r.start}>
                    {daily
                      ? number.format(Number(r.start.slice(-2)))
                      : fmt(r.start)}
                  </time>
                  <b>
                    {display.length > 5 ? compact.format(r.amount) : display}
                  </b>
                  <span>
                    <i style={daily ? { width: fill } : { height: fill }} />
                  </span>
                </button>
              );
            })}
          </div>
          <div className="ms-key">
            <span>
              {t("已记录 {n} / {total} 期", {
                n: recorded,
                total: rows.length,
              })}
            </span>
            <span>— {missing}</span>
          </div>
        </div>
        <section className="ms-evidence">
          <div aria-live="polite" aria-atomic="true">
            <strong>{label(selected)}</strong>
            <b>{selected.points ? amount(selected) : missing}</b>
            {m.metric && prev && !!selected.points && (
              <small>
                {t("较上个有记录周期变化 {value}", {
                  value: val(selected.amount - prev.amount),
                })}
              </small>
            )}
            {!m.metric && (
              <small>
                {t("排期任务完成")} {selected.done} / {selected.total}
              </small>
            )}
          </div>
          <div className="ms-evidence-rows" key={selected.start}>
            {selected.observations.map((p, i) => (
              <div key={i}>
                {!singleValue && <time dateTime={p.date}>{fmt(p.date)}</time>}
                {singleValue && !p.report_id && !p.todo_id && !p.note && (
                  <small>{t("暂无来源记录")}</small>
                )}
                {!singleValue && p.value != null && (
                  <strong>
                    {m.aggregate === "sum" ? t("本次增量") + " " : ""}
                    {val(p.value)}
                  </strong>
                )}
                {p.note && <p>{p.note}</p>}
                {p.report_id && (
                  <Link href={"/?report=" + p.report_id}>
                    {reportNames.get(p.report_id) || t("查看简报")} ↗
                  </Link>
                )}
                {p.todo_id && taskNames.has(p.todo_id) && (
                  <Link href={"/todo?todo=" + p.todo_id}>
                    {taskNames.get(p.todo_id)} ↗
                  </Link>
                )}
              </div>
            ))}
            {otherReports.length > 0 && (
              <div>
                <small>{t("本期发布的简报")}</small>
                {otherReports.map((r) => (
                  <Link key={r.id} href={"/?report=" + r.id}>
                    {r.title} ↗
                  </Link>
                ))}
              </div>
            )}
            {!!selected.tasks.length && (
              <div>
                <small>
                  Todo · {selected.done} / {selected.total}
                </small>
                {selected.tasks.map((r) => (
                  <Link key={r.id} href={"/todo?todo=" + r.id}>
                    {r.done && "✓ "}
                    {r.title} ↗
                  </Link>
                ))}
              </div>
            )}
          </div>
          <div className="ms-tools">
            {record && daily && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => record(selected.start)}
              >
                <Plus size={14} />
                {t("记录进展")}
              </Button>
            )}
            <button className="ms-link" onClick={() => recap(selected)}>
              <Sparkles size={14} />
              {t("复盘本期")}
            </button>
            {(!zone || from !== selected.start || to !== selected.end) && (
              <Link href={dataHref(m, selected.start, selected.end)}>
                Data ↗
              </Link>
            )}
          </div>
        </section>
      </div>
      <details className="ms-period-table">
        <summary>{t("周期明细")}</summary>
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
                <tr key={r.start} data-selected={r === selected}>
                  <td>{label(r)}</td>
                  <td>
                    {r.done} / {r.total}
                  </td>
                  <td>{r.reports}</td>
                  <td>{amount(r)}</td>
                  <td>
                    <Link href={dataHref(m, r.start, r.end)}>
                      {t("查看数据")} ↗
                    </Link>
                    <button className="ms-link" onClick={() => recap(r)}>
                      {t("复盘本期")}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!m.metric && (
          <small>{t("周期任务按期次统计，其他任务按排期开始日统计")}</small>
        )}
      </details>
    </div>
  );
}
