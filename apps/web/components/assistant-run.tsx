import type { ChatProgress } from "@/lib/assistant-stream";
import { useI18n } from "./i18n-provider";

const labels: Record<string, string> = {
  read_workspace: "读取工作区",
  read_statistics: "查询统计数据",
  read_context_tree: "读取 Context 目录",
  find_context: "搜索 Context",
  read_context: "读取 Context 正文",
  read_delegations: "查询持续委托",
  find_todos: "搜索任务",
  find_reports: "搜索简报",
  read_handoff: "查看交接信息",
  read_changes: "查询变化",
  read_milestones: "查询里程碑",
  propose_milestone: "拟定里程碑变更",
  read_calendar: "查询日历",
  read_calendar_event: "读取日历节点",
  read_todo: "读取任务",
  read_report: "读取简报",
  propose_context: "拟定 Context 变更",
  propose_todo: "拟定新任务",
  propose_schedule: "拟定排期",
  propose_report: "拟定简报",
  propose_task_change: "拟定任务变更",
  web_search: "联网搜索",
  web_fetch: "读取网页",
  mcp: "MCP",
  unknown: "未授权的工具",
};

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
              <span title={tool}>{t(labels[tool] || tool)}</span>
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
