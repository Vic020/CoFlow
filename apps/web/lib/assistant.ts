export type TeamAIBudget = {
  limit: number;
  used: number;
  tokens: number;
  unreported: number;
  resets_at: string;
  revision: number;
  exhausted: boolean;
};
export type AIConfig = {
  budget?: TeamAIBudget;
  id: string;
  name: string;
  scope: "team" | "personal";
  provider: string;
  protocol: string;
  base_url: string;
  model: string;
  revision: number;
  is_default: boolean;
  verified_at: string | null;
  editable: boolean;
};
export type AIApprovalMode = "ask" | "manual" | "auto";
export type AIActionDecision =
  | "confirm"
  | "retry"
  | "cancel"
  | "allow-session"
  | "always-allow";

export type AIAction = {
  available?: boolean;
  retryable?: boolean;
  decided_at?: string;
  id: string;
  kind: string;
  title: string;
  payload: {
    uncovered_dates?: string[];
    milestone?: import("./milestone").Change;
    collected_reports?: { id: string; title: string; date?: string }[];
    knowledge?: import("./context").ContextEntry;
    context_id?: string;
    board_revision?: number;
    expected_revision?: number;
    column_id?: string;
    change_action?: string;
    assignee_id?: string;
    assignee_name?: string;
    original_column_name?: string;
    original_assignee_name?: string;
    project_name?: string;
    column_name?: string;
    repeat_dates?: string[];
    original_schedule?: import("./calendar").Schedule;
    title?: string;
    body?: string;
    todo_id?: string;
    project_id?: string;
    schedule?: import("./calendar").Schedule;
  };
  state: "pending" | "done" | "failed" | "cancelled";
  result?: {
    id?: string;
    error?: string;
    approval_mode?: "saved" | "auto";
    recorded_count?: number;
    linked_count?: number;
    error_code?: string;
  };
};
type ChatFailure = {
  code: string;
  run?: import("./assistant-stream").ChatProgress[];
};
export function chatErrorLabel(message: string) {
  return message === "模型输出达到长度上限，请减少单次内容后重试"
    ? "模型输出达到长度上限，本轮草稿未提交。多篇资料可在 Context 逐项提取。"
    : message;
}
export const modelToolFailures: Readonly<Record<string, string>> = {
  tool_call_id_invalid: "模型工具调用 ID 无效",
  tool_arguments_too_large: "模型工具参数过长",
};
export function chatFailureMessage(code?: string): string {
  if (code && Object.hasOwn(modelToolFailures, code)) return modelToolFailures[code];
  switch (code) {
    case "usage_missing":
      return "模型未返回用量，已暂停后续调用以保护个人预算";
    case "network":
      return "无法连接模型服务";
    case "invalid_response":
      return "模型回复格式无效";
    case "http_401":
      return "模型服务拒绝了凭证";
    case "http_403":
      return "模型服务拒绝了访问";
    case "http_429":
      return "模型服务限流，请稍后重试";
    case "output_length":
      return "模型输出达到长度上限，请减少单次内容后重试";
    case "timeout":
      return "本轮处理超时，请缩小范围或重试同一请求";
    case "team_budget":
      return "团队 AI 配置本月调用次数已用尽，请切换配置或联系管理员";
    case "task_tokens":
      return "已达到个人任务 Token 预算，请调整预算后继续";
    case "tool_budget":
      return "工具步骤已达上限，请缩小请求范围";
    case "result_too_large":
      return "查询结果过大，请缩小项目或时间范围";
    case "interrupted":
      return "模型流已中断，请重试同一请求";
    default:
      if (code && /^http_[45]\d\d$/.test(code)) return "模型服务返回错误";
      return "此会话尚未收到回复，可手动重试。";
  }
}
export type AITurn = {
  diagnose_turn?: number;
  approval_mode?: AIApprovalMode;
  run?: import("./assistant-stream").ChatProgress[];
  previous?: { message: string; failure?: ChatFailure };
  model_retries?: number;
  web_enabled?: boolean;
  web_config_id?: string;
  web_provider?: string;
  web_config_revision?: number;
  web_requests?: number;
  web_sources?: { title: string; url: string }[];
  usage?: { input: number; output: number; total: number; known: boolean };
  trace?: { name: string; state: string; at: string }[];
  request_id: string;
  user: string;
  reply: string;
  actions: AIAction[];
  links: { title: string; url: string }[];
};
export type AIPendingRequest = {
  diagnose_turn?: number;
  approval_mode?: AIApprovalMode;
  message: string;
  request_id: string;
  config_id: string;
  conversation_id: string;
  web_enabled?: boolean;
  web_config_id?: string;
  locale?: string;
  context?: Record<string, string>;
  template_id?: string;
  template_version?: number;
  parameters?: Record<string, string>;
  mcp_ids?: string[];
};
export type AIConversation = {
  unanswered?: AIPendingRequest;
  context_auto?: boolean;
  context_task?: {
    id: string;
    status: import("./assistant-tasks").AssistantTask["status"];
    step_index: number;
    step_status: import("./ai-operations").AIOperationStep["state"];
  };
  last_failure?: ChatFailure;
  parameters?: Record<string, string>;
  revision: number;
  updated_at: string;
  archived_at?: string | null;
  deleted_at?: string | null;
  config_snapshot?: AIConfig;
  template?: AITemplate;
  id: string;
  title: string;
  config_id: string;
  turns?: AITurn[];
};
export function contextTaskMessage(c: AIConversation) {
  if (
    c.context_task?.step_status === "running" &&
    c.context_task.status === "running"
  )
    return "该来源正在后台处理。";
  const code = c.last_failure?.code;
  if (code && code !== "unknown")
    return chatErrorLabel(chatFailureMessage(code));
  if (c.context_task?.status === "stopped") return "任务已暂停，可继续";
  return "这次提取没有保存回复或具体失败原因。";
}

// Older one-click requests pin the template server-side. Replaying their
// internal prompt as ordinary chat cannot resume the source-scoped job.
export function pendingContextTask(c: AIConversation) {
  return (
    !!c.unanswered &&
    !c.turns?.length &&
    (c.context_auto === true ||
      (c.context_auto === undefined &&
        c.template?.id === "context-one-click" &&
        !c.unanswered.template_id &&
        c.unanswered.context?.page === "/context"))
  );
}
export type MilestoneScope = {
  milestone_action: "collect" | "organize";
  project: string;
  domain: string;
  member: string;
  milestone: string;
};
export const aiProviders = [
  {
    id: "deepseek",
    name: "DeepSeek",
    base: "https://api.deepseek.com",
    protocol: "chat-completions",
    models: ["deepseek-flash", "deepseek-v4-pro"],
  },
  {
    id: "glm",
    name: "智谱 / GLM",
    base: "https://open.bigmodel.cn/api/paas/v4",
    protocol: "chat-completions",
    models: ["glm-5.3"],
  },
  {
    id: "openai",
    name: "OpenAI / Codex",
    base: "https://api.openai.com/v1",
    protocol: "responses",
    models: ["gpt-5.4", "gpt-5.4-mini"],
  },
  {
    id: "compatible",
    name: "兼容 API",
    base: "",
    protocol: "chat-completions",
    models: [],
  },
];
export const aiQuickTasks = [
  "查看项目进度",
  "安排任务时间",
  "整理交付简报",
] as const;
export function defaultAIConfig(configs: AIConfig[]) {
  const ready = configs.filter((c) => c.verified_at);
  return (
    ready.find((c) => c.scope === "team" && c.is_default) ||
    ready.find((c) => c.scope === "personal" && c.is_default) ||
    ready.find((c) => c.scope === "team") ||
    ready[0]
  );
}
// Only Go-generated object links are navigable; model text stays plain text.
export function safeAssistantLink(url: string) {
  if (url.startsWith("/calendar?") && url.length < 3000) {
    const parsed = new URL(url, "https://coflow.invalid");
    const params = parsed.searchParams;
    const allowed = [
      "mode",
      "date",
      "timezone",
      "filters",
      "project",
      "domain",
      "member",
    ];
    if (params.get("mode") === "schedule")
      return (
        parsed.pathname === "/calendar" &&
        !parsed.hash &&
        /^\d{4}-\d{2}-\d{2}$/.test(params.get("date") || "") &&
        [...params.keys()].every(
          (k) => allowed.includes(k) && params.getAll(k).length === 1,
        )
      );
  }
  if (url.startsWith("/statistics?") && url.length < 3000) {
    const parsed = new URL(url, "https://coflow.invalid");
    const allowed = [
      "from",
      "to",
      "timezone",
      "filters",
      "project",
      "domain",
      "member",
      "metric",
      "group_by",
      "group",
      "agent",
      "model",
    ];
    return (
      parsed.pathname === "/statistics" &&
      !parsed.hash &&
      [...parsed.searchParams.keys()].every((k) => allowed.includes(k)) &&
      ["from", "to"].every((k) =>
        /^\d{4}-\d{2}-\d{2}$/.test(parsed.searchParams.get(k) || ""),
      )
    );
  }
  return /^\/(?:\?(?:report)=[a-zA-Z0-9_-]+|todo\?todo=[a-zA-Z0-9_-]+|milestone\?filters=1&id=[a-zA-Z0-9_-]+|context\?context=[a-zA-Z0-9_-]+|calendar\?event=[a-zA-Z0-9_-]+)$/.test(
    url,
  );
}

export type AITemplate = {
  id: string;
  scope: "builtin" | "personal" | "team";
  title: string;
  description: string;
  instructions: string;
  parameters: { name: string; label: string; required: boolean }[];
  tools: string[];
  version: number;
  revision: number;
  editable: boolean;
};
export type AIJob = {
  last_run_state?: string;
  parameters: Record<string, string>;
  id: string;
  title: string;
  config_id: string;
  config_revision: number;
  template: AITemplate;
  context: Record<string, string>;
  prompt: string;
  locale: string;
  timezone: string;
  local_time: string;
  weekdays: number[];
  publish: boolean;
  enabled: boolean;
  revision: number;
  next_run_at: string;
};
export type AIRun = {
  id: string;
  job_id: string;
  scheduled_at: string;
  state: string;
  attempts: number;
  conversation_id: string | null;
  report_id: string | null;
  message: string;
  finished_at: string | null;
};
export type AIMCPTool = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};
export type AIMCP = {
  id: string;
  name: string;
  scope: "personal" | "team";
  url: string;
  revision: number;
  tools: AIMCPTool[];
  approved_tools: AIMCPTool[];
  verified_at: string | null;
  editable: boolean;
  token?: string;
  auth_type?: "oauth" | "bearer";
  oauth_client_id?: string;
  oauth_issuer?: string;
  oauth_scope?: string;
  oauth_status?: "disconnected" | "connected" | "revoked" | "expired";
  oauth_expires_at?: string | null;
  oauth_refreshable?: boolean;
  oauth_revocable?: boolean;
};
export function templateTitle(
  t: AITemplate,
  tr: (s: string) => string = (s) => s,
) {
  if (t.scope !== "builtin") return t.title;
  return tr(
    (
      {
        "context-one-click": "Context 提取与整理",
        "builtin-wiki": "整理 Context Wiki",
        "builtin-context-init": "初始化 Context",
        "builtin-knowledge": "记住决定",
        "builtin-progress": "查看项目进度",
        "builtin-schedule": "安排任务时间",
        "builtin-brief": "整理交付简报",
      } as Record<string, string>
    )[t.id] || t.title,
  );
}
export function templateDescription(
  t: AITemplate,
  tr: (s: string) => string = (s) => s,
) {
  if (t.scope !== "builtin") return t.description;
  return tr(
    (
      {
        "builtin-wiki": "维护项目介绍、目录与引用",
        "builtin-context-init": "从项目记录提取首批知识草稿",
        "builtin-knowledge": "保留来源，确认背景与约束",
        "builtin-progress": "任务、进展与阻塞",
        "builtin-schedule": "预览后确认排期",
        "builtin-brief": "从实际交付生成草稿",
      } as Record<string, string>
    )[t.id] || t.description,
  );
}
export function templateParameterLabel(
  t: AITemplate,
  p: { name: string; label: string },
  tr: (s: string) => string = (s) => s,
) {
  if (t.scope !== "builtin") return p.label;
  return tr(
    (
      { project: "项目", period: "时间范围", dates: "日期" } as Record<
        string,
        string
      >
    )[p.name] || p.label,
  );
}

export function reusableDeepSeekConfigs(
  configs: AIConfig[],
  scope: AIConfig["scope"],
) {
  return configs
    .filter(
      (c) =>
        c.scope === scope &&
        c.editable &&
        c.verified_at &&
        c.provider === "deepseek" &&
        /^https:\/\/api\.deepseek\.com(?:\/v1)?\/?$/.test(c.base_url),
    )
    .sort((a, b) => Number(b.is_default) - Number(a.is_default));
}

export type WebConfig = {
  model_config_id?: string;
  id: string;
  name: string;
  scope: "team" | "personal";
  provider: string;
  revision: number;
  is_default: boolean;
  verified_at: string | null;
  editable: boolean;
};
export const webProviders = [
  { id: "tavily", name: "Tavily", url: "https://api.tavily.com" },
  {
    id: "deepseek",
    name: "DeepSeek",
    url: "https://api.deepseek.com/v1/tools",
  },
  { id: "exa", name: "Exa", url: "https://api.exa.ai" },
  { id: "firecrawl", name: "Firecrawl", url: "https://api.firecrawl.dev/v2" },
];
export function webConfigLabel(c: WebConfig) {
  const provider =
    webProviders.find((p) => p.id === c.provider)?.name || c.provider;
  return c.name === provider ? provider : `${c.name} · ${provider}`;
}
export function defaultWebConfig(configs: WebConfig[]) {
  const ready = configs.filter((c) => c.verified_at);
  return (
    ready.find((c) => c.scope === "team" && c.is_default) ||
    ready.find((c) => c.scope === "personal" && c.is_default) ||
    ready.find((c) => c.scope === "team") ||
    ready[0]
  );
}
export function safeWebSourceLink(raw: string) {
  try {
    const u = new URL(raw);
    const h = u.hostname.toLowerCase().replace(/\.$/, "");
    if (
      [...u.searchParams.keys()].some(
        (k) =>
          [
            "token",
            "access_token",
            "api_key",
            "password",
            "secret",
            "authorization",
          ].includes(k.toLowerCase()) && u.searchParams.get(k),
      )
    )
      return false;
    if (
      u.protocol !== "https:" ||
      u.username ||
      u.password ||
      u.port ||
      !h.includes(".") ||
      h === "localhost" ||
      /\.(localhost|local|internal)$/.test(h)
    )
      return false;
    if (/^\d+(\.\d+){3}$/.test(h)) {
      const [a, b] = h.split(".").map(Number);
      if (
        a === 0 ||
        a === 10 ||
        a === 127 ||
        a >= 224 ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) ||
        (a === 100 && b >= 64 && b <= 127)
      )
        return false;
    }
    return true;
  } catch {
    return false;
  }
}
