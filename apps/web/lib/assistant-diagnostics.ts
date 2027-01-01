import type { AIAction, AITurn } from "./assistant";
import { modelToolFailures } from "./assistant.ts";
import type { ChatProgress } from "./assistant-stream";

export const toolLabels: Record<string, string> = {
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

export const contextDraftReasons = {
  context_kind_invalid: "Context 类型缺失或无效",
  context_visibility_invalid: "Context 可见范围缺失或无效",
  context_body_too_large: "Context 正文超过 20000 字节",
};
const reasons: Record<string, string> = {
  ...modelToolFailures,
  ...contextDraftReasons,
  invalid_input: "参数未通过校验",
  forbidden: "权限不足",
  conflict: "数据已变更",
  not_found: "记录不可用",
  rate_limit: "请求受限",
  inconsistent: "补充数据未通过核对",
  timeout: "处理超时",
  result_too_large: "查询结果过大，请缩小项目或时间范围",
  unknown: "未记录具体失败原因",
};
export function reasonLabel(code: string) {
  return Object.hasOwn(reasons, code) ? reasons[code] : reasons.unknown;
}

const phases = new Set<ChatProgress["phase"]>([
  "queued",
  "stopping",
  "usage",
  "memory",
  "continue",
  "model",
  "retry",
  "tools",
  "summary",
  "recover",
  "tool",
  "compact",
  "skipped",
  "review",
]);
const failureCodes = new Set([
  ...Object.keys(modelToolFailures),
  "invalid_response",
  "output_length",
  "usage_missing",
  "timeout",
  "network",
  "task_tokens",
  "team_budget",
  "tool_budget",
  "result_too_large",
  "interrupted",
]);
function count(n?: number) {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0
    ? n
    : undefined;
}
function knownTool(name: string) {
  return Object.hasOwn(toolLabels, name) ? name : "unknown";
}
function safeReason(code?: string) {
  if (code) return Object.hasOwn(reasons, code) ? code : "unknown";
}

function actionReceipt(a: AIAction) {
  const change = a.payload?.milestone;
  const measured =
    a.kind === "propose_milestone" &&
    (change?.action === "checkin" || change?.action === "collect");
  const mode = a.result?.approval_mode;
  const state = ["pending", "done", "failed", "cancelled"].includes(a.state)
    ? a.state
    : "unknown";
  const action =
    a.kind === "propose_task_change"
      ? a.payload?.change_action
      : change?.action;
  return {
    kind: knownTool(a.kind),
    operation:
      action &&
      [
        "assign",
        "move",
        "complete",
        "reopen",
        "comment",
        "submit-review",
        "create",
        "edit",
        "plan",
        "skip",
        "restore",
        "checkin",
        "collect",
        "finish",
        "archive",
      ].includes(action)
        ? action
        : undefined,
    state,
    reports:
      measured && change.action === "collect"
        ? count(change.report_ids?.length)
        : undefined,
    linked:
      measured && change.action === "collect" && state === "done"
        ? count(a.result?.linked_count)
        : undefined,
    approval: mode === "auto" || mode === "saved" ? mode : undefined,
    reason:
      state === "failed"
        ? (safeReason(a.result?.error_code) ?? "unknown")
        : undefined,
    prepared: measured
      ? (change.points?.length ?? (change.point ? 1 : undefined))
      : undefined,
    uncovered: measured ? a.payload.uncovered_dates?.length : undefined,
    recorded:
      measured &&
      state === "done" &&
      (change.action !== "collect" || change.points?.length)
        ? count(a.result?.recorded_count)
        : undefined,
    unavailable: state === "done" && a.available === false ? true : undefined,
  };
}

// A portable report must be rebuilt from a closed set of enums and counts.
// Never spread an API record, even a trace. Legacy MCP tool names, client IDs
// and error strings can contain private information.
export function runDiagnostics(input: {
  number: number;
  workflow?: "context";
  turn?: AITurn;
  events?: ChatProgress[];
  failure?: string;
  running?: boolean;
}) {
  const { turn, number, failure, running } = input;
  const events = turn?.run?.length ? turn.run : input.events;
  const steps = events?.length
    ? events.map((e) => ({
        phase: phases.has(e.phase) ? e.phase : "unknown",
        count: count(e.count),
        elapsed_ms: count(e.elapsed_ms),
        tokens: count(e.tokens),
        tool: e.tool ? knownTool(e.tool) : undefined,
        state:
          e.state && ["read", "prepared", "failed"].includes(e.state)
            ? e.state
            : undefined,
        reason: safeReason(e.reason),
        items: count(e.items),
        has_more: e.has_more === true ? true : undefined,
      }))
    : (turn?.trace ?? []).map((e) => ({
        phase: "tool",
        tool: knownTool(e.name),
        state: ["read", "prepared", "failed"].includes(e.state)
          ? e.state
          : "unknown",
      }));
  const actions = (turn?.actions ?? []).map(actionReceipt);
  const reads = steps.filter((e) => e.state === "read").length;
  const toolFailures = steps.filter((e) => e.state === "failed").length;
  const done = actions.filter((a) => a.state === "done").length;
  const pending = actions.filter((a) => a.state === "pending").length;
  const failed = actions.filter((a) => a.state === "failed").length;
  const uncovered = actions.reduce((sum, a) => sum + (a.uncovered || 0), 0);
  const mismatch = actions.some(
    (a) =>
      (a.recorded !== undefined &&
        a.prepared !== undefined &&
        a.recorded !== a.prepared) ||
      (a.linked !== undefined &&
        a.reports !== undefined &&
        a.linked !== a.reports),
  );
  const failureCode =
    failure && (failureCodes.has(failure) || /^http_[45]\d\d$/.test(failure))
      ? failure
      : "unknown";
  return {
    schema: "coflow.chat.v1",
    workflow: input.workflow === "context" ? "context" : undefined,
    turn: turn ? count(number) : undefined,
    diagnosis_of: count(turn?.diagnose_turn),
    response: turn ? "answered" : running ? "running" : "unanswered",
    failure: !turn && !running ? failureCode : undefined,
    sources: count(turn?.links?.length),
    tokens: turn?.usage?.known ? count(turn.usage.total) : undefined,
    retries: count(turn?.model_retries),
    reads: steps.length ? reads : undefined,
    toolFailures,
    done,
    pending,
    failed,
    uncovered,
    mismatch,
    actions,
    steps,
  };
}
