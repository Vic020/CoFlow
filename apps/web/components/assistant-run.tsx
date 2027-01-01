import { useEffect, useState } from "react";
import { Copy, ScanSearch } from "lucide-react";
import type { AITurn } from "@/lib/assistant";
import {
  runDiagnostics,
  toolLabels,
  reasonLabel,
} from "@/lib/assistant-diagnostics";
import type { ChatProgress } from "@/lib/assistant-stream";
import { useI18n } from "./i18n-provider";

export function RunSteps({ events }: { events: ChatProgress[] }) {
  const { t, locale } = useI18n();
  return (
    <ol className="ai-run-steps">
      {events.map((item, index) => {
        const { phase, count, tool, state } = item;
        const duration = item.elapsed_ms
          ? new Intl.NumberFormat(locale, {
              style: "unit",
              unit: item.elapsed_ms < 1000 ? "millisecond" : "second",
              maximumFractionDigits: 1,
            }).format(
              item.elapsed_ms < 1000 ? item.elapsed_ms : item.elapsed_ms / 1000,
            )
          : "";
        if (phase === "tool" && tool)
          return (
            <li key={index} data-state={state}>
              <span title={tool}>{t(toolLabels[tool] || tool)}</span>
              <small>
                {t(
                  state === "prepared"
                    ? "已拟稿"
                    : state === "failed"
                      ? "失败"
                      : "已读取",
                )}
                {item.items !== undefined &&
                  " · " + t("{count} 项", { count: item.items })}
                {item.has_more && " · " + t("本次读取还有下一页")}
                {item.reason && " · " + t(reasonLabel(item.reason))}
                {duration && " · " + duration}
              </small>
            </li>
          );
        return (
          <li key={index} data-phase={phase}>
            {t(
              {
                queued: "已排队，等待执行…",
                stopping: "正在暂停…",
                review: "发现 {count} 个日期未纳入草稿",
                memory: "已压缩较早的工具结果",
                continue: "接续上段回复",
                usage: "模型用量",
                model: "第 {count} 轮",
                tools: "调用 {count} 个工具",
                compact: "输出被截断，改用精简生成",
                retry: "重试 {count}",
                summary: "汇总已有结果",
                skipped: "本批 {count} 个请求超出工具额度，已跳过",
                recover: "核对已保存的回复",
                tool: "工具请求",
              }[phase],
              { count },
            )}
            {phase === "retry" && item.reason && (
              <small>{t(reasonLabel(item.reason))}</small>
            )}
            {phase === "usage" && (
              <small>
                {item.tokens
                  ? item.tokens.toLocaleString(locale) + " Token"
                  : t("未返回用量")}
                {duration && " · " + duration}
              </small>
            )}
          </li>
        );
      })}
    </ol>
  );
}

type RunProps = {
  number: number;
  workflow?: "context";
  turn?: AITurn;
  events?: ChatProgress[];
  running?: boolean;
  failure?: string;
  diagnose?: (message: string) => void;
};

export function TurnDetails(props: RunProps) {
  const { t, date, locale } = useI18n();
  const { turn, number, diagnose, running } = props;
  const [copy, setCopy] = useState<"idle" | "done" | "failed">("idle");
  const [asking, setAsking] = useState(false);
  const [expectation, setExpectation] = useState("");
  const report = runDiagnostics(props);
  const events = turn?.run ?? props.events;
  useEffect(() => {
    if (copy === "idle") return;
    const timer = setTimeout(() => setCopy("idle"), 2400);
    return () => clearTimeout(timer);
  }, [copy]);

  const warning = report.failed
    ? t("{count} 项执行失败", { count: report.failed })
    : report.uncovered
      ? t("{count} 个日期未纳入草稿", { count: report.uncovered })
      : report.mismatch
        ? t("写入数与草稿不符")
        : report.toolFailures
          ? t("{count} 次工具调用失败", { count: report.toolFailures })
          : "";
  const status =
    warning ||
    (report.pending
      ? t("{count} 项待确认", { count: report.pending })
      : report.done
        ? t("已执行 {count} 项", { count: report.done })
        : "");
  async function copyReport() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
      setCopy("done");
    } catch {
      setCopy("failed");
    }
  }
  return (
    <details className="ai-trace">
      <summary>{t("执行记录")}</summary>
      <section className="ai-diagnostics">
        <div className="ai-diagnostic-heading">
          <strong>
            {turn
              ? t("第 {count} 条回复", { count: number })
              : t(running ? "运行中" : "未收到回复")}
          </strong>
          {report.reads !== undefined && (
            <span>{t("读取 {count} 次", { count: report.reads })}</span>
          )}
          {report.sources !== undefined && (
            <span>{t("{count} 条来源", { count: report.sources })}</span>
          )}
          {report.tokens !== undefined ? (
            <span>{report.tokens.toLocaleString(locale)} tokens</span>
          ) : (
            !running && turn && <span>{t("用量未知")}</span>
          )}
          {!!report.retries && (
            <span>{t("模型重试 {0} 次", { 0: report.retries })}</span>
          )}
          {turn && !report.actions.length && <span>{t("无变更卡片")}</span>}
          {status && (
            <span className={warning ? "ai-run-warning" : ""}>{status}</span>
          )}
          {report.failure && report.failure !== "unknown" && (
            <code>{report.failure}</code>
          )}
        </div>
        {report.actions.map((action, i) => (
          <div className="ai-diagnostic-action" key={i}>
            <span>{t(toolLabels[action.kind])}</span>
            {action.reports !== undefined && (
              <span>
                {t("新增关联简报 {count} 篇", { count: action.reports })}
              </span>
            )}
            {action.linked !== undefined && (
              <span>
                {t("已关联 {count} 篇简报", { count: action.linked })}
              </span>
            )}
            {action.approval && (
              <span>
                {t(
                  action.approval === "saved"
                    ? "已按授权自动执行"
                    : "已自动执行",
                )}
              </span>
            )}
            {action.prepared !== undefined && (
              <span>{t("草稿 {count} 条", { count: action.prepared })}</span>
            )}
            {action.recorded !== undefined ? (
              <strong>
                {t("已写入 {count} 条", { count: action.recorded })}
              </strong>
            ) : (
              <strong data-state={action.state}>
                {t(
                  {
                    pending: "待确认",
                    failed: "执行失败",
                    cancelled: "已取消",
                    done: "已执行",
                    unknown: "状态未知",
                  }[action.state] || "状态未知",
                )}
              </strong>
            )}
            {action.state === "done" &&
              action.prepared !== undefined &&
              action.recorded === undefined && (
                <span>{t("回执未记录条数")}</span>
              )}
            {action.reason && (
              <span className="ai-run-warning">
                {t(reasonLabel(action.reason))}
              </span>
            )}
            {action.unavailable && <span>{t("执行结果当前不可访问")}</span>}
          </div>
        ))}
        {events?.length ? (
          <RunSteps events={events} />
        ) : (
          turn?.trace?.map((x, i) => (
            <p key={i}>
              {x.name} · {t(x.state)} · {date(x.at)}
            </p>
          ))
        )}
        {asking && diagnose ? (
          <form
            className="ai-diagnostic-question"
            onSubmit={(e) => {
              e.preventDefault();
              diagnose(
                [
                  t(
                    "请排查第 {count} 条回复，对照原请求、回答和执行记录，定位偏差并给出下一步建议。",
                    { count: number },
                  ),
                  expectation.trim(),
                ]
                  .filter(Boolean)
                  .join("\n"),
              );
              setAsking(false);
              setExpectation("");
            }}
          >
            <input
              aria-label={t("预期结果")}
              autoFocus
              maxLength={480}
              placeholder={t("哪里不符合预期？（选填）")}
              value={expectation}
              onChange={(e) => setExpectation(e.target.value)}
            />
            <small>
              {t("使用当前模型分析这轮对话，可能产生费用。不会执行操作。")}
            </small>
            <div className="ai-diagnostic-controls">
              <button type="button" onClick={() => setAsking(false)}>
                {t("取消")}
              </button>
              <button type="submit">{t("发送排查")}</button>
            </div>
          </form>
        ) : (
          <div className="ai-diagnostic-controls">
            {turn && !running && <span>{t("结果不符合预期？")}</span>}
            <div className="ai-diagnostic-actions">
              {diagnose && (
                <button type="button" onClick={() => setAsking(true)}>
                  <ScanSearch size={14} />
                  {t("让 AI 排查")}
                </button>
              )}
              <button type="button" onClick={copyReport}>
                <Copy size={13} />
                <span aria-live="polite">
                  {t(
                    copy === "done"
                      ? "已复制"
                      : copy === "failed"
                        ? "复制失败"
                        : "复制脱敏诊断",
                  )}
                </span>
              </button>
            </div>
          </div>
        )}
      </section>
    </details>
  );
}

export function RunDetails({ events }: { events?: ChatProgress[] }) {
  const { t } = useI18n();
  if (!events?.length) return null;
  return (
    <details className="ai-trace">
      <summary>{t("执行记录")}</summary>
      <RunSteps events={events} />
    </details>
  );
}
