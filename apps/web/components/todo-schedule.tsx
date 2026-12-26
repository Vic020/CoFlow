"use client";
import { Repeat2 } from "lucide-react";
import { useI18n } from "./i18n-provider";
import { ScheduleEditor } from "./schedule-editor";
import { SelectMenu } from "./ui/select-menu";
import {
  addDays,
  civilDay,
  validCivilDay,
  type Schedule,
} from "@/lib/calendar";
import { taskDay, frequencies, weekly, repeatDates } from "@/lib/task-dates";
import type { Todo, RepeatRule } from "@/lib/todo";

export function TodoSchedule({
  value,
  onChange,
  allowRepeat = true,
}: {
  value: Todo;
  onChange: (s: Schedule | null, r?: RepeatRule) => void;
  allowRepeat?: boolean;
}) {
  const { t, locale, timeZone } = useI18n();
  const s = value.schedule,
    r = value.repeat,
    start = taskDay(s);
  const first = validCivilDay(start) ? start : civilDay(new Date(), timeZone);
  const weekday = new Date(first + "T12:00Z").getUTCDay();
  const dates = repeatDates(s, r);
  const days = r?.weekdays?.length ? r.weekdays : [weekday];
  const dayFormat = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    timeZone: "UTC",
  });
  function change(next: Schedule | null) {
    if (
      next?.kind === "date-range" &&
      s?.kind === "date-range" &&
      next.start_date !== s.start_date &&
      (!s.end_date || s.end_date === s.start_date)
    )
      next = { ...next, end_date: next.start_date };
    const d = taskDay(next);
    if (!next || !r) {
      onChange(next);
      return;
    }
    if (start !== d && validCivilDay(d)) {
      onChange(next, {
        ...r,
        ...(r.frequency === "custom"
          ? { additional_dates: r.additional_dates?.filter((x) => x > d) }
          : {}),
        weekdays: undefined,
        until:
          r.until <= d ||
          !validCivilDay(start) ||
          r.until === addDays(start, 27)
            ? addDays(d, 27)
            : r.until,
      });
    } else onChange(next, r);
  }
  return (
    <div className="todo-schedule">
      <ScheduleEditor value={s} onChange={change} />
      {allowRepeat && (
        <div className="repeat-controls">
          <label>
            {value.recurrence ? t("从本期续排") : t("重复规则")}
            <SelectMenu
              variant="field"
              label={value.recurrence ? t("从本期续排") : t("重复规则")}
              value={r?.frequency || ""}
              onChange={(next) => {
                const frequency = next as RepeatRule["frequency"];
                if (!frequency) {
                  onChange(s || null);
                  return;
                }
                onChange(
                  s || {
                    kind: "date-range",
                    start_date: first,
                    end_date: first,
                  },
                  {
                    frequency,
                    until:
                      frequency === "monthly"
                        ? addDays(first, 100)
                        : r?.until || weekly(first).until,
                  },
                );
              }}
              options={[
                {
                  value: "",
                  label: value.recurrence ? t("仅修改本期") : t("仅一次"),
                },
                ...Object.entries(frequencies).map(([key, label]) => ({
                  value: key, label: t(label),
                })),
              ]}
            />
          </label>
          {r && r.frequency !== "custom" && (
            <label>
              {t("重复至")}
              <input
                required
                type="date"
                value={r.until}
                min={addDays(first, 1)}
                onChange={(e) => onChange(s!, { ...r, until: e.target.value })}
              />
            </label>
          )}
        </div>
      )}
      {r?.frequency === "custom" && (
        <div className="repeat-custom">
          <label>
            {t("增加日期")}
            <input
              type="date"
              min={addDays(first, 1)}
              onChange={(e) => {
                const d = e.currentTarget.value;
                if (!validCivilDay(d) || d <= first) return;
                const list = Array.from(
                  new Set([...(r.additional_dates || []), d]),
                ).sort();
                onChange(s!, {
                  ...r,
                  additional_dates: list,
                  until: list.at(-1)!,
                });
                e.currentTarget.value = "";
              }}
            />
          </label>
          <div className="repeat-week">
            {r.additional_dates?.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => {
                  const list = r.additional_dates!.filter((x) => x !== d);
                  onChange(s!, {
                    ...r,
                    additional_dates: list,
                    until: list.at(-1) || first,
                  });
                }}
              >
                {d} ×
              </button>
            ))}
          </div>
        </div>
      )}
      {r && (
        <>
          {(r.frequency === "weekly" || r.frequency === "biweekly") && (
            <div className="repeat-week">
              {[1, 2, 3, 4, 5, 6, 0].map((w) => (
                <button
                  key={w}
                  type="button"
                  aria-pressed={days.includes(w)}
                  disabled={weekday === w}
                  onClick={() =>
                    onChange(s!, {
                      ...r,
                      weekdays: days.includes(w)
                        ? days.filter((d) => w !== d)
                        : [...days, w],
                    })
                  }
                >
                  {dayFormat.format(new Date(Date.UTC(2026, 0, 4 + w)))}
                </button>
              ))}
            </div>
          )}
          {dates.length ? (
            <details className="repeat-preview">
              <summary>
                <Repeat2 size={14} />
                {t("共 {n} 期，新增 {count} 项任务", {
                  n: dates.length,
                  count: dates.length - (value.id ? 1 : 0),
                })}{" "}
                · {t("预览排期")}
              </summary>
              <div>
                {dates.map((d) => (
                  <time key={d}>{d}</time>
                ))}
              </div>
              {value.due_date && (
                <small>{t("后续任务的截止日期按首期相对天数顺延")}</small>
              )}
            </details>
          ) : (
            <small role="alert" className="error-text">
              {r.frequency === "workday" && [0, 6].includes(weekday)
                ? t("首期日期不符合重复规则")
                : t("每次请安排 2 至 120 期")}
            </small>
          )}
        </>
      )}
    </div>
  );
}
