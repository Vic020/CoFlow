"use client";

import { useState } from "react";
import { cliAIPreview, cliReceipt, cliReviewJSON, type CLIReceipt } from "@/lib/cli-ai-review";
import { browserOperation } from "@/lib/cli-browser-operation";
import { useAuth } from "./auth-gate";
import { useI18n } from "./i18n-provider";
import { Button } from "./ui/button";
import { request } from "@/lib/types";

type CLIRequest = {
  command: string;
  method: string;
  path: string;
  server: string;
  team_id: string;
  user_id: string;
  request_id?: string;
  expires_at?: string;
  body?: Record<string, unknown>;
};

function parseRequest(input: string): CLIRequest {
  const value = JSON.parse(input);
  if (!value || typeof value.command !== "string" || !browserOperation(value.command, value.method, value.path)
    || (("request_id" in value || "status" in value || "expires_at" in value)
      && (typeof value.request_id !== "string" || !/^[0-9a-f]{32}$/.test(value.request_id)
        || value.status !== "pending" || typeof value.expires_at !== "string" || !Number.isFinite(Date.parse(value.expires_at))))
    || typeof value.server !== "string" || !value.team_id || !value.user_id
    || (value.body !== undefined && (!value.body || typeof value.body !== "object" || Array.isArray(value.body)))) {
    throw new Error();
  }
  const server = new URL(value.server);
  if (server.origin !== window.location.origin || server.username || server.password
    || server.pathname !== "/" || server.search || server.hash) throw new Error();
  return value;
}

function Receipt({ result }: { result: CLIReceipt }) {
  const { t, date } = useI18n();
  const { authorization, budget, connection, json } = result;
  if (json) return <pre aria-label={t("执行结果")}>{json}</pre>;
  return (
    <section role="status" aria-label={t("执行结果")} className="cli-ai-summary">
      <strong>{t(result.message)}</strong>
      {authorization && (
        <>
          <p>{t("授权服务器")} · <bdi dir="ltr">{authorization.host}</bdi></p>
          <Button type="button" onClick={authorization.open}>{t("继续授权")}</Button>
        </>
      )}
      {connection && (
        <p>{t("连接 ID")} · <code>{connection.id}</code> · {t("修订号 {revision}", { revision: String(connection.revision) })}</p>
      )}
      {budget && (
        <>
          <p>
            {budget.limit
              ? t("本月已调用 {used} / {limit} 次", { used: budget.used, limit: budget.limit })
              : t("本月已调用 {used} 次 · 不限次数", { used: budget.used })}
            {budget.exhausted && <strong className="error-text"> · {t("已用尽")}</strong>}
          </p>
          <p>
            {t("已统计 {tokens} Token", { tokens: budget.tokens })}
            {budget.unreported > 0 && " · " + t("{count} 次未返回用量", { count: budget.unreported })}
          </p>
          <p>
            {t("{date} 重置", { date: date(budget.resets_at, {
              timeZone: "UTC", year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
            }) + " UTC" })} · {t("修订号 {revision}", { revision: String(budget.revision) })}
          </p>
        </>
      )}
    </section>
  );
}

export function CLIRequestReview() {
  const { t, date } = useI18n();
  const { me } = useAuth();
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<{
    review: CLIRequest;
    preview: ReturnType<typeof cliAIPreview>;
  }>();
  const { review, preview } = pending || {};
  const [result, setResult] = useState<CLIReceipt>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const team = me?.teams.find(({ id }) => id === me.current_team);
  const matches = review && review.user_id === me?.user.id && review.team_id === team?.id;

  const restricted = me?.role === "admin" ? "" : review?.command === "ai budget-set"
    ? "只有管理员可管理团队 AI 配置"
    : review?.command === "ai mcp-create" && review.body?.scope === "team"
      ? "仅管理员可管理团队连接" : "";

  async function confirm(reject = false) {
    if (!review || !matches || busy || (reject ? !review.request_id : !!restricted)) return;
    setBusy(true);
    setResult(undefined);
    setError("");
    try {
      const headers = { "X-CoFlow-CLI-User": review.user_id, "X-CoFlow-CLI-Team": review.team_id };
      const response = reject && review.request_id
        ? await request("/cli/requests/" + review.request_id + "/reject", {
            method: "POST", headers, body: JSON.stringify(review),
          })
        : await request(review.path, {
            method: review.method,
            cache: "no-store",
            headers: review.request_id ? {
              ...headers, "X-CoFlow-CLI-Request": review.request_id, "X-CoFlow-CLI-Command": review.command,
            } : headers,
            body: JSON.stringify(review.body),
          });
      setResult(reject
        ? { message: "请求已拒绝" }
        : cliReceipt(review.command, response, (url) => window.location.assign(url)));
      setPending(undefined);
      setInput("");
    } catch (e) {
      setPending(undefined);
      const message = e instanceof Error ? e.message : "";
      setError(!message || (preview && (e instanceof SyntaxError || /https?:|authorization_url|access_token|refresh_token|code_verifier/i.test(message)))
        ? "无法核对返回结果，请刷新后查看。" : message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <form className="token-form" onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        setPending(undefined);
        setError("");
        setResult(undefined);
        try {
          const review = parseRequest(input);
          const preview = cliAIPreview(review.command, review.body);
          setPending({ review, preview });
          if (preview || review.command.startsWith("ai ")) setInput("");
        } catch {
          if (/secret|password|credential|token|api_key|authorization/i.test(input)) setInput("");
          setError("无法识别这份请求。请检查是否来自当前站点的 CoFlow CLI。");
        }
      }}>
        <label>
          {t("粘贴终端生成的请求")}
          <textarea rows={3} autoComplete="off" spellCheck={false} required value={input} disabled={busy} onChange={(event) => {
            setInput(event.target.value);
            setPending(undefined);
            setResult(undefined);
            setError("");
          }} />
        </label>
        <Button type="submit" disabled={busy}>{t("查看请求")}</Button>
      </form>
      {review && (
        <section className="cli-request-preview">
          {preview && (
            <div className="cli-ai-summary">
              <strong>
                {t(preview.title)}
                {preview.limit !== undefined && " · " + (preview.limit
                  ? t("上限 {limit} 次", { limit: preview.limit })
                  : t("不限次数"))}
              </strong>
              <p>{t(preview.hint)}</p>
              {review.command === "ai mcp-create" && !!review.body?.id && <p>{t("修改连接会清除原工具授权。")}</p>}
              {review.command === "ai mcp-create" && review.body?.scope === "team" && (
                <p>{t("团队成员将通过此授权使用你批准的只读工具。")}</p>
              )}
            </div>
          )}
          <p>{t("账号与空间")} · {me?.user.name} · {team?.name}</p>
          <p>{review.command} · {review.method} {review.path}</p>
          {review.request_id && review.expires_at && (
            <p>{t("请求编号")} · <code>{review.request_id}</code> · {t("有效期至")} {date(review.expires_at, { dateStyle: "short", timeStyle: "short" })}</p>
          )}
          {preview?.revision !== undefined
            ? <p>{t("修订号 {revision}", { revision: String(preview.revision) })}</p>
            : review.body && <pre>{cliReviewJSON(review.body)}</pre>}
          {!matches && <p role="alert">{t("请切换到请求中指定的账号与空间。")}</p>}
          {matches && restricted && <p role="alert">{t(restricted)}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={busy || !matches || !!restricted} onClick={() => void confirm()}>{t("用当前账号执行")}</Button>
            {review.request_id && (
              <Button type="button" variant="outline" disabled={busy || !matches} onClick={() => void confirm(true)}>{t("拒绝请求")}</Button>
            )}
          </div>
        </section>
      )}
      {error && <p role="alert" className="error-text">{t(error)}</p>}
      {result && <Receipt result={result} />}
    </>
  );
}
