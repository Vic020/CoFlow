import { Flag } from "lucide-react";
import type { ReactNode } from "react";
import type { CalendarItem } from "@/lib/calendar";
import { useI18n } from "./i18n-provider";

// Keep dated work visible even when several milestones span the entire month.
// Only the preview is compressed. The day's agenda always contains every item.
export function CalendarDayEntries({
  day,
  items,
  onSelect,
  render,
  week = false,
}: {
  day: string;
  items: CalendarItem[];
  onSelect: (day: string) => void;
  render: (item: CalendarItem) => ReactNode;
  week?: boolean;
}) {
  const { t, locale } = useI18n();
  const ongoing: CalendarItem[] = [],
    dated: CalendarItem[] = [];
  for (const item of items) {
    const s = item.schedule;
    if (
      item.source === "milestone" &&
      s?.kind === "date-range" &&
      s.start_date &&
      s.start_date < day &&
      s.end_date &&
      day < s.end_date &&
      item.due_date !== day
    )
      ongoing.push(item);
    else dated.push(item);
  }
  const limit = week ? 4 : 3;
  const hidden = Math.max(0, dated.length - limit);
  const label = t("里程碑") + " · " + ongoing.length.toLocaleString(locale);
  return (
    <>
      {dated.slice(0, limit).map(render)}
      {(hidden > 0 || ongoing.length > 0) && (
        <button
          type="button"
          className={week ? "week-more day-more" : "calendar-overflow day-more"}
          title={[...dated.slice(limit), ...ongoing]
            .map((item) => item.title)
            .join("\n")}
          onClick={(event) => {
            onSelect(day);
            // In a narrow pane the agenda is below the calendar, outside the viewport.
            const heading = event.currentTarget
              .closest(".calendar-layout")
              ?.querySelector<HTMLElement>(".calendar-agenda h3");
            heading?.focus({ preventScroll: true });
            heading?.scrollIntoView({ block: "nearest", inline: "nearest" });
          }}
        >
          {hidden > 0 && t("另有 {count} 项", { count: hidden })}
          {ongoing.length > 0 && (
            <span>
              <Flag size={11} aria-hidden />
              {hidden > 0 ? (
                <>
                  <span className="sr-only">{t("里程碑")}</span>
                  {ongoing.length.toLocaleString(locale)}
                </>
              ) : (
                label
              )}
            </span>
          )}
        </button>
      )}
    </>
  );
}
