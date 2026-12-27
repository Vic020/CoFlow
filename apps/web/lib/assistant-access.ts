import type { AIConfig, AIMCP } from "./assistant";

export function teamBudget(config?: AIConfig) {
  return config?.scope === "team" ? config.budget : undefined;
}

export function budgetLabel(
  config: AIConfig,
  t: (source: string, fields?: Record<string, number>) => string,
) {
  const budget = teamBudget(config);
  if (!budget) return undefined;
  if (budget.exhausted) return t("本月调用次数已用尽");
  return budget.limit
    ? t("本月已调用 {used} / {limit} 次", {
        used: budget.used,
        limit: budget.limit,
      })
    : t("本月已调用 {used} 次 · 不限次数", { used: budget.used });
}

export function mcpDraft(c: AIMCP) {
  const { id, name, scope, url, revision } = c;
  const base = { id, name: name.trim(), scope, url: url.trim(), revision };
  if (c.auth_type === "oauth") {
    return {
      ...base,
      auth_type: "oauth",
      oauth_client_id: c.oauth_client_id?.trim(),
      oauth_scope: c.oauth_scope?.trim(),
      oauth_issuer: c.oauth_issuer?.trim(),
    };
  }
  return { ...base, auth_type: "bearer", token: c.token || "" };
}

export function mcpOAuthState(c: AIMCP, now = Date.now()) {
  if (c.auth_type !== "oauth") return null;
  if (
    c.oauth_status === "connected" &&
    c.oauth_expires_at &&
    !(Date.parse(c.oauth_expires_at) > now)
  )
    return "expired";
  return c.oauth_status || "disconnected";
}

export function canUseMCP(c: AIMCP, now = Date.now()) {
  if (!c.verified_at || !c.approved_tools.length) return false;
  const status = mcpOAuthState(c, now);
  return (
    !status ||
    status === "connected" ||
    (status === "expired" && !!c.oauth_refreshable)
  );
}

// Only a fresh, server-issued authorization request can initiate navigation.
export function mcpAuthorizationURL(value: string) {
  try {
    const url = new URL(value);
    if (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.hash
    )
      return url.href;
  } catch {}
  throw Error("OAuth 授权地址无效");
}

// Reject stale open tabs after another tab switches account or team.
export function assistantHeaders(
  me: { user: { id: string }; current_team: string } | null,
) {
  if (!me) return undefined;
  return {
    "X-CoFlow-CLI-User": me.user.id,
    "X-CoFlow-CLI-Team": me.current_team,
  };
}
