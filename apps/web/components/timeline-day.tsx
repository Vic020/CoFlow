import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { useI18n } from "./i18n-provider";

export function TimelineDay({ label, count, children }: {
  label: string;
  count: number;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(true);
  const id = useId();
  return (
    <section className="day-group">
      <h2>
        <button type="button" className="day-heading" aria-expanded={expanded}
          aria-controls={id} onClick={() => setExpanded(!expanded)}>
          <ChevronDown size={16} />
          <strong>{label}</strong>
          <span>{t("{count} 条更新", { count })}</span>
        </button>
      </h2>
      <div id={id} hidden={!expanded} className="day-reports">{children}</div>
    </section>
  );
}
