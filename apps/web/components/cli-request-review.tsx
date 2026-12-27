"use client";

import { useEffect, useState } from "react";
import { permissionModules, permissionReview, scopeChanges } from "@/lib/credential-scopes";
import { isActiveAgentToken } from "@/lib/report-prompt";
import { cliAIPreview, cliReceipt, cliReviewJSON, type CLIReceipt } from "@/lib/cli-ai-review";
import { parseRequest, parsePermissionLink } from "@/lib/cli-browser-operation";
import { useAuth } from "./auth-gate";
import { useI18n } from "./i18n-provider";
import { Button } from "./ui/button";
import { request } from "@/lib/types";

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

type Credential = {
  id: string; name: string; prefix: string; scopes: string[];
  revoked_at: string | null; expires_at: string | null;
};

function readReview(review: ReturnType<typeof parseRequest>) {
  const changes = review.command === "auth permissions" ? permissionReview(review.path, review.body) : undefined;
  return { review, changes, preview: cliAIPreview(review.command, review.body) };
}

function ChangedScopes({ label, scopes }: { label: string; scopes: string[] }) {
  const { t } = useI18n();
  if (!scopes.length) return null;
  return (
    <div className="credential-scope-list">
      <strong>{label}</strong>
      {scopes.map((scope) => {
        const module = permissionModules.find((m) => m.read === scope || m.write === scope)!;
        return <span key={scope} title={scope}>{t("{module} · {action}", {
          module: t(module.label), action: scope === module.read ? t("读取") : t("写入"),
        })}</span>;
      })}
    </div>
  );
}

export function CLIRequestReview({ tokens, loading, onRefresh }: {
  tokens: Credential[]; loading: boolean; onRefresh: () => Promise<void>;
}) {
  const { t, date } = useI18n();
  const { me } = useAuth();
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<ReturnType<typeof readReview>>();
  const [confirmed, setConfirmed] = useState(false);
  const { review, preview, changes } = pending || {};
  const token = changes && tokens.find((item) => item.id === changes.id);
  const invalid = !changes || loading ? "" :
    !token || !isActiveAgentToken(token) ? "凭证不存在或已失效" :
    token.prefix.startsWith("cf_cli_") ? "CLI 设备授权请重新登录后调整权限" :
    scopeChanges(changes.expected, token.scopes).changed ? "凭证权限已变更，请刷新后重试" : "";
  const locked = changes && (loading || !!invalid || (changes.added.length > 0 && !confirmed));
  const [result, setResult] = useState<CLIReceipt>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const team = me?.teams.find(({ id }) => id === me.current_team);
  const matches = review && review.user_id === me?.user.id && review.team_id === team?.id;

  const restricted = me?.role === "admin" ? "" : review?.command === "ai budget-set"
    ? "只有管理员可管理团队 AI 配置"
    : review?.command === "ai mcp-create" && review.body?.scope === "team"
      ? "仅管理员可管理团队连接" : "";

  useEffect(() => {
    function readLink() {
      const hash = window.location.hash;
      if (!hash.startsWith("#permissions=")) return;
      setPending(undefined);
      setConfirmed(false);
      setResult(undefined);
      setInput("");
      setError("");
      try {
        setPending(readReview(parsePermissionLink(hash, window.location.origin)));
      } catch {
        setError("无法识别这份请求。请检查是否来自当前站点的 CoFlow CLI。");
      }
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
    readLink();
    window.addEventListener("hashchange", readLink);
    return () => window.removeEventListener("hashchange", readLink);
  }, []);

  async function confirm(reject = false) {
    if (!review || !matches || busy || (reject ? !review.request_id : !!restricted || locked)) return;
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
        : changes ? { message: "权限已保存" }
        : cliReceipt(review.command, response, (url) => window.location.assign(url)));
      if (changes && !reject) void onRefresh();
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
      <form className="token-form" hidden={!!changes} onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        setPending(undefined);
        setError("");
        setResult(undefined);
        try {
          const next = readReview(parseRequest(input, window.location.origin));
          setConfirmed(false);
          setPending(next);
          if (next.changes || next.preview || next.review.command.startsWith("ai ")) setInput("");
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
          {changes ? (
            <div className="cli-ai-summary">
              <strong>{t("编辑权限")}{matches && token && <> · {token.name} · {token.prefix}…</>}</strong>
              <ChangedScopes label={t("新增权限")} scopes={changes.added} />
              <ChangedScopes label={t("移除权限")} scopes={changes.removed} />
              {matches && invalid && <p role="alert" className="error-text">{t(invalid)}</p>}
              {matches && !loading && !invalid && changes.added.length > 0 && (
                <label className="credential-replacement">
                  <input type="checkbox" checked={confirmed} disabled={busy}
                    onChange={(event) => setConfirmed(event.target.checked)} />
                  {t("我确认所有使用此凭证的 Agent 都将获得新增权限。")}
                </label>
              )}
            </div>
          ) : <p>{review.command} · {review.method} {review.path}</p>}
          {review.request_id && review.expires_at && (
            <p>{t("请求编号")} · <code>{review.request_id}</code> · {t("有效期至")} {date(review.expires_at, { dateStyle: "short", timeStyle: "short" })}</p>
          )}
          {changes ? null : preview?.revision !== undefined
            ? <p>{t("修订号 {revision}", { revision: String(preview.revision) })}</p>
            : review.body && <pre>{cliReviewJSON(review.body)}</pre>}
          {!matches && <p role="alert">{t("请切换到请求中指定的账号与空间。")}</p>}
          {matches && restricted && <p role="alert">{t(restricted)}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={busy || !matches || !!restricted || !!locked} onClick={() => void confirm()}>{changes ? t("保存权限") : t("用当前账号执行")}</Button>
            {changes && (
              <Button type="button" variant="ghost" disabled={busy} onClick={() => setPending(undefined)}>
                {t("取消")}
              </Button>
            )}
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
