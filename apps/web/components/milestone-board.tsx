"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import {
  CalendarCheck,
  CalendarDays,
  CheckCheck,
  ChevronDown,
  CircleCheck,
  Flag,
  Megaphone,
  Rocket,
  Target,
  Trophy,
} from "lucide-react";
import {
  boardStats,
  kinds,
  metricProgress,
  states,
  totals,
  type Milestone,
} from "@/lib/milestone";
import { civilDay } from "@/lib/calendar";
import { useI18n } from "./i18n-provider";

const icons = { release: Rocket, goal: Target, campaign: Megaphone };

export function BoardStats({ list }: { list: Milestone[] }) {
  const { t, locale } = useI18n();
  const counts = boardStats(list);
  const fmt = new Intl.NumberFormat(locale);
  const cells = [
    { icon: Flag, label: t("里程碑"), value: list.length },
    {
      icon: Trophy,
      label: t("指标达标"),
      value: counts.reached,
      total: counts.goals,
    },
    {
      icon: CheckCheck,
      label: t("任务完成"),
      value: counts.done,
      total: counts.tasks,
    },
    {
      icon: CalendarCheck,
      label: t("任务已排期"),
      value: counts.scheduled,
      total: counts.tasks,
    },
  ];
  return (
    <dl className="ms-stats">
      {cells.map(({ icon: Icon, label, value, total }) => (
        <div key={label}>
          <dt>
            <Icon size={15} />
            {label}
          </dt>
          <dd>
            {total === 0 ? "—" : fmt.format(value)}
            {total != null && total > 0 && <span> / {fmt.format(total)}</span>}
            {!!total && (
              <svg viewBox="0 0 40 40" aria-hidden="true">
                <circle cx="20" cy="20" r="17" />
                <circle
                  cx="20"
                  cy="20"
                  r="17"
                  pathLength="100"
                  strokeDasharray={(100 * value) / total + " 100"}
                />
              </svg>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Meter({ label, ratio }: { label: string; ratio: number }) {
  return (
    <progress
      aria-label={label}
      max={1}
      value={Math.min(1, Math.max(0, ratio))}
    />
  );
}

export function Progress({ m }: { m: Milestone }) {
  const { t, locale, date } = useI18n();
  const { done, total } = totals(m);
  const metric = m.metric ? metricProgress(m) : null;
  const measuredAt = metric && m.points.findLast((p) => p.value != null)?.date;
  const scheduled = m.todos.filter((v) => !v.archived && v.schedule).length;
  const num = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  const pct = new Intl.NumberFormat(locale, {
    style: "percent",
    maximumFractionDigits: 1,
    // Never round a near miss up to 100% before it is actually reached.
    roundingMode: "trunc",
  });
  const ratio = metric ? metric.ratio : done / (total || 1);
  const title = m.metric || t("任务完成");
  const unit = m.metric && m.unit ? (m.unit === "%" ? "%" : " " + m.unit) : "";
  const success = metric ? metric.reached : total > 0 && done === total;
  const secondary = (label: string, value: number) => (
    <div className="ms-secondary">
      <span>{label}</span>
      <Meter label={label} ratio={value / total} />
      <b>
        {num.format(value)} / {num.format(total)}
      </b>
    </div>
  );
  return (
    <div className="ms-progress" data-baseline={metric && !metric.measured}>
      <div className="ms-metric">
        <span>{title}</span>
        {measuredAt && !success && (
          <time dateTime={measuredAt} title={measuredAt}>
            <CalendarCheck size={13} />
            {date(measuredAt + "T12:00:00Z", {
              month: "short",
              day: "numeric",
              timeZone: "UTC",
            })}
          </time>
        )}
        {success && (
          <strong>
            <CircleCheck size={14} />
            {t(metric ? "指标已达标" : "任务已全部完成")}
          </strong>
        )}
      </div>
      {metric || total > 0 ? (
        <>
          <div className="ms-values">
            <span>
              <b>
                {num.format(metric ? m.current : done)}
                {unit === "%" && "%"}
              </b>{" "}
              / {num.format(metric ? m.target : total)}
              {unit}
            </span>
            <strong>{pct.format(ratio)}</strong>
          </div>
          <Meter
            label={
              metric && !metric.measured ? title + " · " + t("基线") : title
            }
            ratio={ratio}
          />
          {metric && (
            <div className="ms-metric-note">
              <span>
                {t("基线")} {num.format(m.baseline)}
                {unit}
                {!metric.measured && " · " + t("尚无实测值")}
              </span>
              <span>
                {!metric.absolute
                  ? t("相对基线进度")
                  : !metric.measured
                    ? t("基线占目标")
                    : metric.reached
                      ? t("目标占比")
                      : t("目标差距") + " " + num.format(metric.gap) + unit}
              </span>
            </div>
          )}
        </>
      ) : (
        <span className="ms-meta">{t("尚未绑定任务")}</span>
      )}
      {total > 0 && (
        <div className="ms-secondary-group">
          {metric && secondary(t("任务完成"), done)}
          {secondary(t("任务已排期"), scheduled)}
        </div>
      )}
    </div>
  );
}

export function MilestoneCard({
  m,
  project,
  expanded,
  revealOnMount,
  toggle,
  actions,
  children,
}: {
  m: Milestone;
  project?: string;
  expanded: boolean;
  revealOnMount: boolean;
  toggle: () => void;
  actions: ReactNode;
  children: ReactNode;
}) {
  const { t, date, timeZone } = useI18n();
  const Icon = icons[m.kind];
  const ref = useRef<HTMLElement>(null);
  const initialTarget = useRef(revealOnMount);
  const wasExpanded = useRef(expanded);
  useLayoutEffect(() => {
    // Enlarging a card can move it to the next grid row. Keep the
    // disclosure in view for keyboard and pointer users alike.
    if (expanded === wasExpanded.current) return;
    wasExpanded.current = expanded;
    if (expanded) ref.current?.scrollIntoView({ block: "start" });
    else
      ref.current
        ?.querySelector(".ms-toggle")
        ?.scrollIntoView({ block: "nearest" });
  }, [expanded]);
  const today = civilDay(new Date(), timeZone);
  const late = m.status === "active" && today > m.end;
  const fmt = (d: string) =>
    date(d + "T12:00:00Z", {
      month: "short",
      day: "numeric",
      year: d.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric",
      timeZone: "UTC",
    });
  // Span only the rows the card needs. The grid packs later items into
  // the shortest column without reparenting cards or losing keyboard focus.
  useLayoutEffect(() => {
    const el = ref.current!;
    let frame = 0;
    const observer = new ResizeObserver(([entry]) => {
      const height = entry.borderBoxSize[0].blockSize;
      el.style.gridRowEnd = "span " + Math.ceil((height + 16) / 4);
      // A deep link needs the final grid positions of the preceding cards.
      if (initialTarget.current && !frame) {
        frame = requestAnimationFrame(() => {
          if (el.getBoundingClientRect().top > window.innerHeight - 300)
            el.scrollIntoView({ block: "start" });
          initialTarget.current = false;
        });
      }
    });
    observer.observe(el, { box: "border-box" });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);
  const panel = "ms-detail-" + m.id;
  return (
    <article
      ref={ref}
      className={"ms-card ms-" + m.kind}
      data-expanded={expanded}
      aria-labelledby={"ms-title-" + m.id}
    >
      <div className="ms-face">
        <div className="ms-kind-row">
          <span className="ms-kind">
            <Icon size={15} />
            {t(kinds[m.kind])}
            {m.version && <b>{m.version}</b>}
          </span>
          {m.status !== "active" ? (
            <span>{t(states[m.status])}</span>
          ) : (
            late && <strong>{t("已逾期")}</strong>
          )}
        </div>
        <h2 id={"ms-title-" + m.id}>
          <button
            onClick={toggle}
            aria-expanded={expanded}
            aria-controls={panel}
          >
            {m.title}
          </button>
        </h2>
        <div className="ms-dates">
          <CalendarDays size={14} />
          {fmt(m.start)} – {fmt(m.end)}
          {project && <span>· {project}</span>}
        </div>
        <Progress m={m} />
        <div className="ms-card-bar">
          <button
            className="ms-toggle"
            aria-label={t(expanded ? "收起详情" : "展开详情") + " · " + m.title}
            onClick={toggle}
            aria-controls={panel}
            aria-expanded={expanded}
          >
            {t(expanded ? "收起详情" : "展开详情")}
            <ChevronDown size={15} />
          </button>
          {actions}
        </div>
      </div>
      <div id={panel} hidden={!expanded}>
        {expanded && children}
      </div>
    </article>
  );
}
