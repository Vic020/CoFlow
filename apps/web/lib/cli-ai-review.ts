import type { TeamAIBudget } from "./assistant";
import { mcpAuthorizationURL } from "./assistant-access.ts";

const oauthActions = {
  "ai mcp-oauth-start": [
    "发起 MCP 授权",
    "执行后先核对服务商域名，再前往服务商完成授权。",
  ],
  "ai mcp-oauth-refresh": [
    "续期 MCP 授权",
    "向服务商申请续期，保留已批准的只读工具。",
  ],
  "ai mcp-oauth-disconnect": [
    "断开 MCP 连接",
    "仅清除本地令牌和工具授权，不向服务商请求撤销。",
  ],
  "ai mcp-oauth-revoke": [
    "撤销 MCP 授权",
    "请求服务商撤销授权，并清除本地令牌和工具授权。",
  ],
} as const;

type Preview = {
  title: string;
  hint: string;
  limit?: number;
  revision?: number;
};

function count(n: unknown): n is number {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
}

export function cliAIPreview(
  command: string,
  body?: Record<string, unknown>,
): Preview | null {
  if (command === "ai mcp-create" && body?.auth_type === "oauth") {
    // Public-client metadata only. Do not preview or submit pasted credentials.
    const fields = [
      "id",
      "name",
      "url",
      "revision",
      "scope",
      "auth_type",
      "oauth_client_id",
      "oauth_issuer",
      "oauth_scope",
    ];
    if (
      Object.entries(body).some(
        ([key, value]) =>
          !fields.includes(key) ||
          (key === "revision" ? !count(value) : typeof value !== "string"),
      ) ||
      typeof body.oauth_client_id !== "string" ||
      !body.oauth_client_id.trim()
    )
      throw Error("无效的 CLI 请求");
    for (const address of [body.url, body.oauth_issuer || undefined]) {
      if (address === undefined) continue;
      const url = new URL(String(address));
      if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
      )
        throw Error("无效的 CLI 请求");
    }
    return {
      title: "保存 MCP OAuth 连接",
      hint: "保存配置后，需单独发起浏览器授权并验证只读工具。",
    };
  }
  if (command === "ai budget-show") {
    if (body !== undefined) throw Error("无效的 CLI 请求");
    return {
      title: "查看团队用量预算",
      hint: "显示此配置本月的调用次数、用量和重置时间。",
    };
  }
  const setLimit = command === "ai budget-set";
  if (!setLimit && !Object.hasOwn(oauthActions, command)) return null;
  if (
    !body ||
    !count(body.expected_revision) ||
    body.expected_revision < 1 ||
    Object.keys(body).some(
      (key) => key !== "expected_revision" && !(setLimit && key === "limit"),
    )
  ) {
    throw Error("无效的 CLI 请求");
  }
  if (setLimit) {
    if (!count(body.limit) || body.limit > 1_000_000_000)
      throw Error("无效的 CLI 请求");
    return {
      title: "设置团队用量预算",
      hint: "仅影响此团队配置。每月 1 日 00:00 UTC 重置，修改上限不清零。",
      limit: body.limit,
      revision: body.expected_revision,
    };
  }
  const [title, hint] = oauthActions[command as keyof typeof oauthActions];
  return { title, hint, revision: body.expected_revision };
}

export type CLIReceipt = {
  message: string;
  authorization?: { host: string; open: () => void };
  budget?: TeamAIBudget;
  connection?: { id: string; revision: number };
  json?: string;
};

export function cliReviewJSON(data: unknown, redact = true) {
  return JSON.stringify(
    data,
    (key, value) => {
      if (/^authorization_url$/i.test(key)) return "••••••";
      return redact &&
        /secret|password|credential|token|api_key|authorization/i.test(key)
        ? "••••••"
        : value;
    },
    2,
  );
}

// Keep the authorization URL out of DOM attributes, receipts and copyable JSON.
// Navigation is only invoked by the user's second click, after checking the host.
export function cliReceipt(
  command: string,
  response: unknown,
  navigate: (url: string) => void,
): CLIReceipt {
  const data = (response ?? {}) as Record<string, unknown>;
  if (command === "ai mcp-oauth-start") {
    if (typeof data.authorization_url !== "string")
      throw Error("OAuth 授权地址无效");
    const target = mcpAuthorizationURL(data.authorization_url);
    return {
      message: "已发起授权，等待服务商确认。",
      authorization: {
        host: new URL(target).host,
        open: () => navigate(target),
      },
    };
  }
  if (command === "ai budget-set" || command === "ai budget-show") {
    const { limit, used, tokens, unreported, resets_at, revision, exhausted } =
      data;
    if (
      !count(used) ||
      !count(limit) ||
      !count(tokens) ||
      !count(unreported) ||
      !count(revision) ||
      typeof exhausted !== "boolean" ||
      typeof resets_at !== "string" ||
      !Number.isFinite(Date.parse(resets_at))
    )
      throw Error("无法核对返回结果，请刷新后查看。");
    return {
      message:
        command === "ai budget-set" ? "团队用量预算已更新" : "团队用量预算",
      budget: {
        limit,
        used,
        tokens,
        unreported,
        resets_at,
        revision,
        exhausted,
      },
    };
  }
  if (
    Object.hasOwn(oauthActions, command) ||
    (command === "ai mcp-create" && data.auth_type === "oauth")
  ) {
    const { id, revision } = data;
    if (typeof id !== "string" || !count(revision))
      throw Error("无法核对返回结果，请刷新后查看。");
    const connection = { id, revision };
    switch (command) {
      case "ai mcp-oauth-revoke":
        return {
          connection,
          message:
            data.revocation_confirmed === true
              ? "服务商已确认撤销请求。"
              : "已断开本地连接。请前往服务商确认撤销。",
        };
      case "ai mcp-oauth-disconnect":
        return { connection, message: "已从 CoFlow 断开。未向服务商请求撤销。" };
      case "ai mcp-oauth-refresh":
        return { connection, message: "授权已续期" };
      default:
        return {
          connection,
          message: "已保存连接，尚未授权。请发起浏览器授权。",
        };
    }
  }
  return {
    message: "执行结果",
    json: cliReviewJSON(response, command.startsWith("ai mcp-")),
  };
}
