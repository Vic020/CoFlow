import type { AIOperation, FailedChat } from "./ai-operations";
import { digestIssue, modules, type DigestStatus } from "./activity-digest.ts";
import { chatFailureMessage, modelToolFailures } from "./assistant.ts";
import { contextDraftReasons, runDiagnostics } from "./assistant-diagnostics.ts";

const schema = "coflow.operation.v1";
const maxFailures = 20;
const origins = new Map([
  ["/", "timeline"],
  ["/todo", "todo"],
  ["/calendar", "calendar"],
  ["/context", "context"],
]);

// Some tasks store a model failure code, others only the original Go error.
// Resolve those messages locally. Never put an unmatched string on the clipboard.
const reasons = new Map([
  ["模型响应超时，请稍后重试", "timeout"],
  ["网络连接中断，请重试", "network"],
  ["来源不可用，请重新选择", "source_unavailable"],
  ["来源已变化，请刷新后重新选择", "source_changed"],
  ["来源已更新，请刷新原页面并重新选择", "source_changed"],
  ["Context 或来源已更新，请重新读取", "conflict"],
  ["AI 操作超出当前范围", "forbidden"],
  ["请先验证 AI 配置", "configuration"],
  ["AI 配置已变化，请开始新对话", "configuration"],
  ["请先配置联网服务", "configuration"],
  ["请先验证联网配置", "configuration"],
  ["记录不存在", "not_found"],
  ["AI 提取未关联指定来源", "source_missing"],
  ["AI 提取需要可追溯来源", "source_missing"],
  ["未生成保存操作，请查看处理说明。", "no_save_action"],
  ["部分 Context 未保存，请查看助手记录", "save_failed"],
  ["任务执行超时，可继续未完成部分", "timeout"],
  ["等待模型回复超时，请重试同一请求", "timeout"],
  ["模型连接超时，请检查服务器网络或稍后重试", "timeout"],
  ["模型连接失败，请检查服务地址或稍后重试", "network"],
  ["模型返回格式无效", "invalid_response"],
  ["模型没有返回可用回复", "invalid_response"],
  ["模型工具参数无效", "invalid_response"],
  ["类型、可见范围或状态无效", "invalid_input"],
  ["模型流返回错误或未完成", "interrupted"],
]);
for (const [code, label] of Object.entries(contextDraftReasons))
  reasons.set(label, code);
for (const code of [
  ...Object.keys(modelToolFailures),
  "usage_missing", "network", "invalid_response", "http_401", "http_403",
  "http_429", "output_length", "timeout", "team_budget", "task_tokens",
  "tool_budget", "result_too_large", "interrupted",
]) reasons.set(chatFailureMessage(code), code);
const codes = new Set([...reasons.values(), "rate_limit", "inconsistent",
  "config_changed", "invalid_summary", "stopped"]);

function failure(error?: string) {
  if (typeof error === "string") {
    for (const part of error.split(" · ")) {
      if (codes.has(part)) return part;
      const code = reasons.get(part);
      if (code) return code;
      const http = /^(?:模型服务返回 HTTP |http_)([45]\d{2})(?:，|$)/.exec(part);
      if (http) return "http_" + http[1];
    }
  }
  return "unknown";
}

function count(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : undefined;
}

function known(value: string, options: string[]) {
  return options.includes(value) ? value : "unknown";
}

export function operationDiagnostic(task: AIOperation, index?: number): string {
  const path = typeof task.origin === "string" ? task.origin.split(/[?#]/)[0] : "";
  const origin = path === "/" ? path : path.replace(/\/$/, "");
  const failed = task.steps.flatMap((step, i) =>
    step.state === "failed" ? [i] : [],
  );
  // Pick from the original array before truncation. A single-item copy must
  // never expand to the whole batch when a retry changes a step's state.
  const selected = index === undefined
    ? failed.slice(0, maxFailures)
    : failed.filter((i) => i === index);
  const steps = selected.map((i) => {
    const step = task.steps[i];
    return {
      number: i + 1,
      source: known(step.source_kind, ["context", "report", "todo", "calendar", "scope"]),
      state: "failed",
      failure: failure(step.error || (task.total === 1 ? task.error : undefined)),
      replan: step.replan === true,
      saved: Array.isArray(step.results) ? step.results.length : undefined,
      review: "review" in step ? count(step.review) : undefined,
    };
  });

  // Tool events describe the batch, not necessarily the chosen source. Keep
  // only the latest failures, using the same tool and reason allowlists as chat.
  const errors = (task.events ?? []).filter((event) => event?.state === "failed");
  const tools = runDiagnostics({
    number: 0,
    events: errors.slice(-5).map(({ tool, reason }) => ({
      phase: "tool",
      state: "failed",
      count: 1,
      tool: typeof tool === "string" ? tool : "unknown",
      reason: typeof reason === "string" ? reason : "unknown",
    })),
  }).steps.map((event) => ({
    tool: event.tool ?? "unknown",
    reason: "reason" in event ? event.reason ?? "unknown" : "unknown",
  }));
  return JSON.stringify({
    schema,
    kind: known(task.kind, ["extract", "organize"]),
    origin: origins.get(origin) ?? "unknown",
    status: known(task.status, [
      "running", "stopping", "completed", "failed", "stopped", "unconfirmed",
    ]),
    failure: index === undefined ? failure(task.error) : undefined,
    total: count(task.total),
    completed: count(task.completed),
    failed: failed.length,
    saved: count(task.saved),
    review: count(task.review),
    tokens: count(task.tokens),
    toolFailures: errors.length,
    tools: tools.length ? tools : undefined,
    steps,
    omitted: index === undefined && failed.length > steps.length
      ? failed.length - steps.length
      : undefined,
  });
}

export function chatTaskDiagnostic(task: FailedChat): string {
  return JSON.stringify({
    schema,
    kind: "chat",
    origin: "assistant",
    status: "failed",
    failure: failure(task.error),
  });
}

export function digestTaskDiagnostic(run: DigestStatus): string {
  const issue = digestIssue(run);
  return JSON.stringify({
    schema,
    kind: "digest",
    origin: "activity",
    status: known(run.state, ["partial", "failed"]),
    module: known(issue.module || "", Object.keys(modules)),
    failure: failure(issue.code),
    otherFailed: issue.other,
    total: run.modules.length,
    processed: count(run.done),
    saved: count(run.saved),
  });
}
