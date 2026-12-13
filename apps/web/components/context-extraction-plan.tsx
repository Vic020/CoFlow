"use client";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { dateKey, request, type Meta } from "@/lib/types";
import {
  previewExtraction,
  allExtractionRows,
  extractionPageSize,
  rowKey,
  sourceKey,
  type ContextAIScope,
  type ExtractionRow,
  type PlanOptions,
} from "@/lib/ai-operations";
import { useI18n } from "./i18n-provider";
import { Button } from "./ui/button";
import { SelectMenu } from "./ui/select-menu";
import { ContentSkeleton } from "./ui/loading-status";
import { publicDemo } from "@/lib/runtime";

const modes = {
  incremental: "增量提取",
  history: "历史回顾",
  existing: "整理存量",
} as const;
const modules: Record<string, string> = {
  report: "Timeline",
  todo: "Todo",
  calendar: "Calendar",
  context: "Context",
};
type Preview = Awaited<ReturnType<typeof previewExtraction>>;
type Query = PlanOptions &
  Pick<ContextAIScope, "project" | "domain" | "member">;
function defaults(timezone: string, scope: ContextAIScope): Query {
  const to = dateKey(new Date().toISOString(), timezone);
  const from = new Date(to + "T00:00:00Z");
  from.setUTCDate(from.getUTCDate() - 29);
  return {
    project: scope.project || "",
    domain: scope.domain || "",
    member: scope.member || "",
    mode: "incremental",
    coverage: "pending",
    kind: "",
    offset: 0,
    limit: extractionPageSize,
    from: from.toISOString().slice(0, 10),
    to,
    timezone,
  };
}
export function ContextExtractionPlan({
  scope,
  meta,
  model,
  disabled,
  onClose,
  onRun,
}: {
  scope: ContextAIScope;
  meta?: Meta;
  model: string;
  disabled: boolean;
  onClose: () => void;
  onRun: (sources: ContextAIScope[], titles: Record<string, string>) => void;
}) {
  const { t, date, timeZone } = useI18n();
  const [query, setQuery] = useState(() => defaults(timeZone, scope));
  const {
    mode,
    project,
    domain,
    member,
    from,
    to,
    offset,
    limit = extractionPageSize,
  } = query;
  const [result, setResult] = useState<{
    query: Query;
    data?: Preview;
    error?: string;
  }>();
  const [selection, setSelection] = useState(new Map<string, ExtractionRow>());
  const [collecting, setCollecting] = useState(false);
  const batch = useRef<AbortController | null>(null);
  const snapshot = useRef<string | undefined>(undefined);
  const initialPage = useRef(true);
  const invalid = mode === "history" && (!from || !to || to < from);
  const data = result?.query === query ? result.data : undefined;
  const error = result?.query === query ? result.error : undefined;
  const existing = mode === "existing";
  const pageSelected =
    !!data?.items.length && data.items.every((x) => selection.has(rowKey(x)));
  useEffect(() => {
    if (invalid) return;
    let active = true;
    const timer = setTimeout(
      () => {
        previewExtraction(request, query, query).then(
          (page) => {
            if (!active) return;
            if (
              snapshot.current !== undefined &&
              snapshot.current !== page.snapshot
            ) {
              setSelection(new Map());
              setResult({ query, error: "来源已变化，请刷新后重新选择" });
              return;
            }
            snapshot.current = page.snapshot;
            if (initialPage.current) {
              initialPage.current = false;
              setSelection(
                new Map(
                  page.items
                    .filter((x) => !x.covered)
                    .slice(0, 5)
                    .map((x) => [rowKey(x), x]),
                ),
              );
            }
            setResult({ query, data: page });
          },
          (e) => {
            if (active) setResult({ query, error: e.message || "AI 操作失败" });
          },
        );
      },
      query.q ? 180 : 0,
    );
    return () => {
      clearTimeout(timer);
      active = false;
      batch.current?.abort();
    };
  }, [query, invalid]);

  function change(filters: Partial<Query>, keepSelection = false) {
    batch.current?.abort();
    setCollecting(false);
    if (!keepSelection) {
      setSelection(new Map());
      snapshot.current = undefined;
      initialPage.current = false;
    }
    setQuery({ ...query, offset: 0, ...filters });
  }
  function toggle(rows: ExtractionRow[], checked: boolean) {
    const next = new Map(selection);
    for (const x of rows) {
      if (checked) next.set(rowKey(x), x);
      else next.delete(rowKey(x));
    }
    setSelection(next);
  }
  async function selectAll() {
    if (!data || collecting) return;
    const controller = new AbortController();
    batch.current = controller;
    setCollecting(true);
    try {
      const rows = await allExtractionRows(
        request,
        query,
        query,
        data,
        controller.signal,
      );
      if (!controller.signal.aborted) setSelection(rows);
    } catch (e) {
      if (!controller.signal.aborted) {
        setSelection(new Map());
        setResult({ query, error: (e as Error).message || "AI 操作失败" });
      }
    } finally {
      if (!controller.signal.aborted) setCollecting(false);
    }
  }
  function run() {
    if (!data || disabled || collecting || !selection.size) return;
    const titles: Record<string, string> = {};
    const sources = Array.from(selection.values(), (row) => {
      const source: ContextAIScope = {
        project,
        domain,
        member,
        mode: existing ? "organize" : "extract",
        source_kind: row.kind,
        source_id: row.id,
        source_revision: row.revision,
      };
      titles[sourceKey(source)] = row.title;
      return source;
    });
    onRun(sources, titles);
  }
  return (
    <div className="extraction-picker">
      <div className="extraction-modes" role="group" aria-label={t("提取方式")}>
        {(Object.keys(modes) as (keyof typeof modes)[]).map((key) => (
          <button
            type="button"
            aria-pressed={key === mode}
            key={key}
            onClick={() => {
              if (key !== mode)
                change({
                  mode: key,
                  kind: "",
                  coverage: key === "incremental" ? "pending" : "all",
                });
            }}
          >
            {t(modes[key])}
          </button>
        ))}
      </div>
      {meta && (
        <div className="extraction-scope">
          <SelectMenu
            label={t("项目")}
            value={project || ""}
            options={[
              { value: "", label: t("全部项目") },
              ...meta.projects.map((p) => ({ value: p.id, label: p.name })),
            ]}
            onChange={(project) => change({ project })}
          />
          <SelectMenu
            label={t("领域")}
            value={domain || ""}
            options={[
              { value: "", label: t("全部领域") },
              ...meta.domains.map((d) => ({ value: d, label: d })),
            ]}
            onChange={(domain) => change({ domain })}
          />
          <SelectMenu
            label={t("成员")}
            value={member || ""}
            options={[
              { value: "", label: t("全部成员") },
              ...meta.members.map((m) => ({ value: m.id, label: m.name })),
            ]}
            onChange={(member) => change({ member })}
          />
        </div>
      )}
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
          <small>{query.timezone}</small>
        </div>
      )}
      <div className="extraction-filters">
        <label>
          <Search size={14} />
          <input
            type="search"
            placeholder={t("搜索标题")}
            aria-label={t("搜索标题")}
            maxLength={120}
            value={query.q || ""}
            onChange={(e) => change({ q: e.target.value })}
          />
        </label>
        {!existing && (
          <>
            <SelectMenu
              label={t("来源模块")}
              value={query.kind || ""}
              options={[
                { value: "", label: t("全部模块") },
                ...["report", "todo", "calendar"].map((value) => ({
                  value,
                  label: modules[value],
                })),
              ]}
              onChange={(kind) => change({ kind })}
            />
            <SelectMenu
              label={t("提取状态")}
              value={query.coverage || "all"}
              options={[
                { value: "pending", label: t("待提取") },
                { value: "covered", label: t("已提取") },
                { value: "all", label: t("全部状态") },
              ]}
              onChange={(coverage) =>
                change({ coverage: coverage as Query["coverage"] })
              }
            />
          </>
        )}
      </div>
      {invalid || error ? (
        <p role="alert" className="error-text">
          {t(invalid ? "日期范围无效" : error!)}{" "}
          {error && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => change({})}
            >
              {t("刷新")}
            </Button>
          )}
        </p>
      ) : !data ? (
        <ContentSkeleton rows={5} />
      ) : (
        <>
          <div className="extraction-summary">
            <strong aria-live="polite">
              {t("已选 {count} / {total} 项", {
                count: selection.size,
                total: data.total,
              })}
            </strong>
            {data.total > 0 && (
              <>
                <button
                  type="button"
                  disabled={collecting || selection.size === data.total}
                  onClick={selectAll}
                >
                  {collecting
                    ? t("正在全选…")
                    : t("全选 {count} 项", { count: data.total })}
                </button>
                {data.total > limit && (
                  <button
                    type="button"
                    disabled={collecting}
                    onClick={() => toggle(data.items, !pageSelected)}
                  >
                    {t(pageSelected ? "取消本页" : "全选本页")}
                  </button>
                )}
                <button
                  type="button"
                  disabled={collecting || !selection.size}
                  onClick={() => setSelection(new Map())}
                >
                  {t("清除选择")}
                </button>
              </>
            )}
          </div>
          {data.items.length ? (
            <div className="extraction-list" key={offset + mode}>
              {data.items.map((x) => (
                <label key={rowKey(x)}>
                  <input
                    type="checkbox"
                    disabled={collecting}
                    checked={selection.has(rowKey(x))}
                    onChange={(e) => toggle([x], e.target.checked)}
                  />
                  <span title={x.title}>{x.title}</span>
                  <small>
                    {x.covered && t("已提取") + " · "}
                    {modules[x.kind]}
                    {x.updated_at &&
                      " · " +
                        date(x.updated_at, { month: "short", day: "numeric" })}
                  </small>
                </label>
              ))}
            </div>
          ) : (
            <p className="extraction-empty">{t("没有符合筛选条件的记录")}</p>
          )}
          {data.total > 0 && (
            <div className="extraction-pages">
              <SelectMenu
                label={t("每页条数")}
                value={String(limit)}
                options={[20, 50, 100].map((n) => ({
                  value: String(n),
                  label: t("每页 {count} 条", { count: n }),
                }))}
                onChange={(v) => change({ limit: Number(v) }, true)}
              />
              <button
                type="button"
                aria-label={t("上一页")}
                disabled={!offset || collecting}
                onClick={() => change({ offset: offset - limit }, true)}
              >
                <ChevronLeft size={14} />
              </button>
              {1 + offset / limit} / {Math.ceil(data.total / limit)}
              <button
                type="button"
                aria-label={t("下一页")}
                disabled={offset + limit >= data.total || collecting}
                onClick={() => change({ offset: offset + limit }, true)}
              >
                <ChevronRight size={14} />
              </button>
            </div>
          )}
        </>
      )}
      <div className="ai-form-actions">
        <small>
          {model} ·{" "}
          {t(
            publicDemo
              ? "离线演示：未调用真实 AI。"
              : "逐项写入 Context，可能计费。",
          )}
        </small>
        <Button type="button" variant="outline" onClick={onClose}>
          {t("取消")}
        </Button>
        <Button
          type="button"
          disabled={disabled || collecting || !data || !selection.size}
          onClick={run}
        >
          {t(existing ? "整理 {count} 项" : "提取 {count} 项", {
            count: selection.size,
          })}
        </Button>
      </div>
    </div>
  );
}
