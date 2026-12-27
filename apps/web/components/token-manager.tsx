"use client";

import { useI18n } from "@/components/i18n-provider";
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ClipboardCheck, Copy, KeyRound, Loader2, Plus, Terminal } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { CLIRequestReview } from "./cli-request-review";
import { CLIDeviceApproval } from "./cli-device-approval";
import { useAuth } from "@/components/auth-gate";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { SelectMenu } from "@/components/ui/select-menu";
import { useAgentPrompt } from "@/lib/agent-prompt";
import { ScopeFields, EditPermissions } from "./credential-permissions";
import { hasBusinessRead, permissionModules } from "@/lib/credential-scopes";
import { isActiveAgentToken as isActive } from "@/lib/report-prompt";
import { Meta, request } from "@/lib/types";
type Token = {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  expires_at: string | null;
  revoked_at: string | null;
  last_used_at: string | null;
};

export function TokenManager() {
  const { t: tr, date: formatDate } = useI18n();
  const { me, credential, setCredential, refreshTokens } = useAuth();

  const router = useRouter();
  const params = useSearchParams();
  const selected = params.get("tab");
  const tab = selected === "review" || selected === "tokens" ? selected : "connect";

  const [tokens, setTokens] = useState<Token[]>([]);
  const [name, setName] = useState("Codex");
  const [days, setDays] = useState("90");
  const [scopes, setScopes] = useState(["reports:read", "reports:write"]);
  const hasReadScope = hasBusinessRead(scopes);
  const [issuedTaskAccess, setIssuedTaskAccess] = useState(false);
  const [issuedScopes, setIssuedScopes] = useState<string[] | undefined>();
  const [replaceExisting, setReplaceExisting] = useState(false);
  const { copyPrompt, prompt, copied, copyError, origin } = useAgentPrompt(
    issuedTaskAccess,
    { scopes: issuedScopes, replaceExisting },
  );
  const [existing, setExisting] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [issued, setIssued] = useState("");
  const mounted = useRef(false);
  const [savedId, setSavedId] = useState("");
  useEffect(() => {
    if (!savedId) return;
    const timer = setTimeout(() => setSavedId(""), 2400);
    return () => clearTimeout(timer);
  }, [savedId]);
  function closeSecret() {
    setIssued("");
    setCredential("");
    setReplaceExisting(false);
    setIssuedScopes(undefined);
  }
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      setCredential("");
    };
  }, [setCredential]);
  const load = useCallback(async () => {
    setError("");
    try {
      setTokens(
        (
          await request<{
            items: Token[];
          }>("/tokens")
        ).items,
      );
      await refreshTokens();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [refreshTokens]);
  useEffect(() => {
    void load();
  }, [load]);
  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !name.trim() || !hasReadScope) return;
    setBusy(true);
    setError("");
    try {
      const v = await request<{
        credential: string;
      }>("/tokens", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          scopes,
          ...(days === "never" ? { never_expires: true } : { expires_in_days: Number(days) }),
        }),
      });
      if (!mounted.current) return;
      setCredential(v.credential);
      setIssuedScopes(scopes);
      setReplaceExisting(false);
      setIssuedTaskAccess(scopes.includes("todos:read"));
      setIssued(v.credential);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function revoke(t: Token) {
    setBusy(true);
    setError("");
    try {
      await request(`/tokens/${t.id}`, {
        method: "DELETE",
      });
      if (credential.startsWith(t.prefix)) setCredential("");
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function useExisting() {
    setBusy(true);
    setError("");
    try {
      const raw = existing.trim();
      const metadata = await request<Meta>("/meta", {
        headers: {
          Authorization: `Bearer ${raw}`,
        },
      });
      if (
        metadata.current_user !== me?.user.id ||
        metadata.team.id !== me.current_team
      )
        throw new Error("凭证必须属于当前账号和当前团队");
      if (!mounted.current) return;
      setCredential(raw);
      const matches = tokens.filter(
        (t) => isActive(t) && raw.startsWith(t.prefix),
      );
      setIssuedScopes(matches.length === 1 ? matches[0].scopes : undefined);
      setReplaceExisting(false);
      setIssuedTaskAccess(
        tokens.some(
          (t) => raw.startsWith(t.prefix) && t.scopes.includes("todos:read"),
        ),
      );
      setIssued(raw);
      setExisting("");
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="team-settings-page credentials-settings-page">
      <nav className="settings-categories" aria-label={tr("Agent 凭证")}>
        {([
          ["connect", "连接 CLI", Terminal],
          ["review", "审查 CLI 请求", ClipboardCheck],
          ["tokens", "我的凭证", KeyRound],
        ] as const).map(([value, label, Icon]) => (
          <button type="button" key={value} aria-current={tab === value ? "page" : undefined}
            onClick={() => router.replace(`/credentials?tab=${value}`, { scroll: false })}>
            <Icon size={15} />
            {tr(label)}
          </button>
        ))}
      </nav>
      <div className="settings-panel credentials-manager">
        {tab === "connect" && <CLIDeviceApproval onRefresh={load} />}
        {tab === "review" && (
          <div className="credentials-review-panel">
            <h2>{tr("审查 CLI 请求")}</h2>
            <CLIRequestReview tokens={tokens} loading={loading} onRefresh={load} />
          </div>
        )}
        <div hidden={tab !== "tokens"}>
      <form className="token-form credentials-create" onSubmit={create}>
        <label>
          {tr("名称")}
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={40}
            placeholder={tr("如：Codex · 本机")}
            disabled={busy}
          />
        </label>
        <label>
          {tr("有效期")}
          <SelectMenu
            variant="field"
            label={tr("有效期")}
            value={days}
            onChange={setDays}
            disabled={busy}
            options={[
              ...[7, 30, 90, 365].map((count) => ({
                value: String(count), label: tr("{count} 天", { count }),
              })),
              { value: "never", label: tr("永久") },
            ]}
          />
        </label>
        <ScopeFields scopes={scopes} onChange={setScopes} busy={busy} />
        <Button type="submit" disabled={busy || !name.trim() || !hasReadScope}>
          {busy ? <Loader2 className="animate-spin" /> : <Plus />}
          {tr("创建凭证")}
        </Button>
      </form>
      <Dialog
        open={!!issued}
        onOpenChange={(open) => {
          if (!open) closeSecret();
        }}
      >
        <DialogContent className="credential-secret-dialog info-dialog">
          <DialogTitle className="modal-title">
            {tr("安装到 Agent")}
          </DialogTitle>
          <DialogDescription className="modal-description">
            {tr("仅展示一次。交给当前项目的 Agent，安装 Skill 和本机凭证。")}
          </DialogDescription>
          <label className="sr-only" htmlFor="issued-token">
            {tr("安装提示词")}
          </label>
          <textarea
            id="issued-token"
            className="credential-plaintext"
            readOnly
            value={prompt}
            rows={7}
            spellCheck={false}
            onFocus={(e) => e.currentTarget.select()}
          />
          <p className="credential-next-command">
            {tr("安装后，对 Agent 说：")}
            <code>
              {tr(
                issuedScopes?.includes("todos:write")
                  ? "管理 CoFlow 任务"
                  : issuedScopes?.includes("reports:write")
                    ? "上报 CoFlow"
                    : "读取 CoFlow 工作",
              )}
            </code>
          </p>
          <label className="credential-replacement">
            <input
              type="checkbox"
              checked={replaceExisting}
              onChange={(e) => setReplaceExisting(e.target.checked)}
            />
            {tr("授权替换同团队、同成员的本机旧凭证")}
          </label>
          <div className="credential-dialog-actions">
            <Button
              size="sm"
              onClick={() => void copyPrompt()}
              disabled={!origin}
            >
              {copied ? <Check /> : <Copy />}
              {copied ? tr("已复制") : tr("复制安装提示词")}
            </Button>
          </div>
          {copyError && (
            <p role="alert" className="error-text">
              {tr(copyError)}
            </p>
          )}
        </DialogContent>
      </Dialog>
      {(error || copyError) && (
        <p className="error-text" role="alert">
          {tr(error || copyError)}
        </p>
      )}
      <div className="credentials-list-heading">
        <h2>
          {tr("我的凭证")}
          <span>{tokens.length}</span>
        </h2>
        <span>{tr("仅当前团队")}</span>
      </div>
      <p className="credential-guidance">
        {tr(
          "修改权限后无需更换密钥。所有使用此凭证的 Agent 从下次请求起生效。",
        )}
      </p>
      {loading ? (
        <div className="credentials-empty">
          <Loader2 className="animate-spin" />
          {tr("正在读取凭证…")}
        </div>
      ) : tokens.length ? (
        <div className="credentials-list">
          {[...tokens]
            .sort((a, b) => Number(isActive(b)) - Number(isActive(a)))
            .map((t) => {
              const active = isActive(t);
              const device = t.prefix.startsWith("cf_cli_");
              return (
                <div className="credential-row" key={t.id}>
                  <span
                    className={`credential-icon${active ? "" : " inactive"}`}
                  >
                    <KeyRound size={18} />
                  </span>
                  <div className="credential-identity">
                    <strong>{t.name}</strong>
                    <code>{t.prefix}…</code>
                  </div>
                  <div className="credential-permissions">
                    <div className="credential-scope-list">
                      {t.scopes.map((scope) => {
                        const module = permissionModules.find(({ read, write }) => scope === read || scope === write);
                        return <span key={scope} title={scope}>
                          {module ? tr("{module} · {action}", {
                            module: tr(module.label),
                            action: scope === module.read ? tr("读取") : tr("写入"),
                          }) : scope}
                        </span>;
                      })}
                    </div>
                    {active && device && <small>{tr("如需更改权限，请重新配对 CLI。")}</small>}
                    <small>
                      {t.last_used_at
                        ? tr("最近使用 {0}", {
                            0: formatDate(t.last_used_at),
                          })
                        : tr("尚未使用")}
                    </small>
                  </div>
                  <div
                    className={`credential-state${active ? "" : " inactive"}`}
                  >
                    {t.revoked_at
                      ? tr("已撤销")
                      : !active
                        ? tr("已过期")
                        : tr("有效")}
                    <small>
                      {t.expires_at === null ? tr("永久") : tr("{0} 到期", { 0: formatDate(t.expires_at) })}
                    </small>
                  </div>
                  {active ? (
                    <div className="credential-row-actions">
                      {!device && (
                        <EditPermissions
                          token={t}
                          disabled={busy}
                          saved={savedId === t.id}
                          reload={load}
                          onSave={(updated) => {
                            setTokens((items) => items.map((item) =>
                              item.id === t.id ? { ...item, scopes: updated } : item,
                            ));
                            setSavedId(t.id);
                            void refreshTokens();
                          }}
                        />
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => void revoke(t)}
                        aria-label={tr("撤销 {0}", {
                          0: t.name,
                        })}
                      >
                        {tr("撤销")}
                      </Button>
                    </div>
                  ) : (
                    <span className="credential-action-spacer" />
                  )}
                </div>
              );
            })}
        </div>
      ) : (
        <div className="credentials-empty">
          <KeyRound size={22} />
          <span>{error ? tr("暂时无法读取凭证") : tr("还没有凭证")}</span>
          {error && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setError("");
                setLoading(true);
                void load();
              }}
            >
              {tr("重试")}
            </Button>
          )}
        </div>
      )}
      <details className="existing-credential">
        <summary>{tr("使用已保存的凭证")}</summary>
        <div className="credentials-existing-row">
          <label className="sr-only" htmlFor="existing-token">
            {tr("已保存的 Agent 凭证")}
          </label>
          <input
            id="existing-token"
            type="password"
            autoComplete="off"
            value={existing}
            onChange={(e) => setExisting(e.target.value)}
            placeholder={tr("粘贴 cf_ 开头的凭证")}
            disabled={busy}
          />
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !existing.trim()}
            onClick={() => void useExisting()}
          >
            {tr("验证并使用")}
          </Button>
        </div>
      </details>
        </div>
      </div>
    </section>
  );
}
