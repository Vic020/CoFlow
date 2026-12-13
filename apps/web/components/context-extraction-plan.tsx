"use client";
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { dateKey, request } from "@/lib/types";
import {
  previewExtraction,
  extractionPageSize,
  sourceKey,
  type ContextAIScope,
  type PlanOptions,
} from "@/lib/ai-operations";
import { useI18n } from "./i18n-provider";
import { Button } from "./ui/button";
import { ContentSkeleton } from "./ui/loading-status";
import { publicDemo } from "@/lib/runtime";

const choices = [
  [
    "incremental",
    "增量提取",
    "从 Timeline、Todo 和 Calendar 选取尚未引用或版本已更新的记录，跳过已覆盖的来源。",
  ],
  [
    "history",
    "历史回顾",
    "按最后更新时间查找简报、任务和日历节点，包含已提取过的来源。",
  ],
  [
    "existing",
    "整理存量",
    "只整理当前范围内已有的 Context 文档，保留原始记录。",
  ],
] as const;
const modules: Record<string, string> = {
  report: "Timeline",
  todo: "Todo",
  calendar: "Calendar",
  context: "Context",
};
type Preview = Awaited<ReturnType<typeof previewExtraction>>;
function defaults(timezone: string): PlanOptions {
  const to = dateKey(new Date().toISOString(), timezone);
  const from = new Date(to + "T00:00:00Z");
  from.setUTCDate(from.getUTCDate() - 29);
  return {
    mode: "incremental",
    offset: 0,
    from: from.toISOString().slice(0, 10),
    to,
    timezone,
  };
}
export function ContextExtractionPlan({
  scope,
  model,
  disabled,
  onClose,
  onRun,
}: {
  scope: ContextAIScope;
  model: string;
  disabled: boolean;
  onClose: () => void;
  onRun: (sources: ContextAIScope[], titles: Record<string, string>) => void;
}) {
  const { t, date, timeZone } = useI18n();
  const [options, setOptions] = useState(() => defaults(timeZone));
  const [result, setResult] = useState<{
    options: PlanOptions;
    data?: Preview;
    error?: string;
  }>();
  const [selection, setSelection] = useState<string[]>([]);
  const { mode, from, to, offset } = options;
  const badDates = mode === "history" && (!from || !to || to < from);
  const data = result?.options === options ? result.data : undefined;
  const error = result?.options === options ? result.error : undefined;
  const { project, domain, member } = scope;
  useEffect(() => {
    if (badDates) return;
    let live = true;
    previewExtraction(request, { project, domain, member }, options).then(
      (data) => {
        if (!live) return;
        setSelection(data.items.slice(0, 5).map((x) => x.kind + ":" + x.id));
        setResult({ options, data });
      },
      (e) => {
        if (live) setResult({ options, error: e.message || "AI 操作失败" });
      },
    );
    return () => {
      live = false;
    };
  }, [options, badDates, project, domain, member]);
  function change(next: Partial<PlanOptions>) {
    setOptions({ ...options, offset: 0, ...next });
  }
  function run() {
    if (!data || disabled || !selection.length) return;
    const titles: Record<string, string> = {};
    const sources: ContextAIScope[] = [];
    for (const row of data.items) {
      const source: ContextAIScope = {
        ...scope,
        mode: mode === "existing" ? "organize" : "extract",
        source_kind: row.kind,
        source_id: row.id,
        source_revision: row.revision,
      };
      if (!selection.includes(sourceKey(source))) continue;
      titles[sourceKey(source)] = row.title;
      sources.push(source);
    }
    if (sources.length) onRun(sources, titles);
  }
  return (
    <div className="extraction-picker">
      <div className="extraction-modes" role="group" aria-label={t("提取方式")}>
        {choices.map(([key, label]) => (
          <button
            type="button"
            aria-pressed={key === mode}
            key={key}
            onClick={() => {
              if (mode !== key) change({ mode: key });
            }}
          >
            {t(label)}
          </button>
        ))}
      </div>
      <p className="muted">{t(choices.find((x) => x[0] === mode)![2])}</p>
      {mode === "history" && (
        <div className="extraction-dates">
          <label>
            {t("开始日期")}
            <input
              type="date"
              value={from}
              max={to}
              onChange={(e) => change({ from: e.target.value })}
            />
          </label>
          <label>
            {t("结束日期")}
            <input
              type="date"
              value={to}
              min={from}
              onChange={(e) => change({ to: e.target.value })}
            />
          </label>
          <small>{options.timezone}</small>
        </div>
      )}
      {badDates ? (
        <p role="alert" className="error-text">
          {t("日期范围无效")}
        </p>
      ) : error ? (
        <p role="alert" className="error-text">
          {t(error)}{" "}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => change({ offset })}
          >
            {t("重试")}
          </Button>
        </p>
      ) : !data ? (
        <ContentSkeleton rows={4} />
      ) : (
        <>
          <div className="extraction-summary">
            <strong>{t("可选 {count} 项", { count: data.total })}</strong>
            {mode === "incremental" && (
              <span>{t("已跳过 {count} 项", { count: data.skipped })}</span>
            )}
            {!!data.items.length && (
              <button
                type="button"
                onClick={() =>
                  setSelection(
                    selection.length === data.items.length
                      ? []
                      : data.items.map((x) => x.kind + ":" + x.id),
                  )
                }
              >
                {t(
                  selection.length === data.items.length
                    ? "清除选择"
                    : "全选本页",
                )}
              </button>
            )}
          </div>
          {data.items.length ? (
            <div className="extraction-list" key={offset + mode}>
              {data.items.map((x) => {
                const key = x.kind + ":" + x.id;
                return (
                  <label key={key}>
                    <input
                      type="checkbox"
                      checked={selection.includes(key)}
                      onChange={() =>
                        setSelection((prev) =>
                          prev.includes(key)
                            ? prev.filter((i) => i !== key)
                            : [...prev, key],
                        )
                      }
                    />
                    <span title={x.title}>{x.title}</span>
                    <small>
                      {modules[x.kind]}
                      {x.updated_at &&
                        " · " +
                          date(x.updated_at, {
                            month: "short",
                            day: "numeric",
                          })}
                    </small>
                  </label>
                );
              })}
            </div>
          ) : (
            <p className="extraction-empty">
              {t(
                mode === "incremental"
                  ? "没有待提取的变化，可切换到历史回顾。"
                  : "当前范围没有可处理的文档。",
              )}
            </p>
          )}
          {(data.total > extractionPageSize || offset > 0) && (
            <div className="extraction-pages">
              <button
                type="button"
                aria-label={t("上一页")}
                disabled={!offset}
                onClick={() =>
                  change({ offset: Math.max(0, offset - extractionPageSize) })
                }
              >
                <ChevronLeft size={14} />
              </button>
              {t("仅处理本页所选来源")} · {1 + offset / extractionPageSize}/
              {Math.ceil(data.total / extractionPageSize)}
              <button
                type="button"
                aria-label={t("下一页")}
                disabled={offset + extractionPageSize >= data.total}
                onClick={() => change({ offset: offset + extractionPageSize })}
              >
                <ChevronRight size={14} />
              </button>
            </div>
          )}
        </>
      )}
      <p className="muted">
        {model} ·{" "}
        {t(
          publicDemo
            ? "离线演示：未调用真实 AI。"
            : "逐项调用模型，可能产生费用。仅写入 Context，停止后保留已保存的内容。",
        )}
      </p>
      <div className="ai-form-actions">
        <Button type="button" variant="outline" onClick={onClose}>
          {t("取消")}
        </Button>
        <Button
          type="button"
          disabled={disabled || !data || !selection.length}
          onClick={run}
        >
          {t(mode === "existing" ? "整理 {count} 项" : "提取 {count} 项", {
            count: data ? selection.length : 0,
          })}
        </Button>
      </div>
    </div>
  );
}
