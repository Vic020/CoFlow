"use client";

import { useSearchParams, useRouter } from "next/navigation";
import { useAssistant } from "./assistant-provider";
import { WebSettings } from "./web-settings";
import { Globe } from "lucide-react";
import { AISettings } from "./assistant-settings";
import { MessageSquare } from "lucide-react";
import { useI18n } from "@/components/i18n-provider";
import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Copy,
  Loader2,
  UserPlus,
  Users,
  Mail,
  FolderKanban,
  Tags,
} from "lucide-react";
import { CatalogManager } from "@/components/catalog-manager";
import { Button } from "@/components/ui/button";
import { SelectMenu } from "@/components/ui/select-menu";
import { Meta, request } from "@/lib/types";
type Invite = {
  id: string;
  email: string;
  expires_at: string;
  used_at: string | null;
  revoked_at: string | null;
};
export function TeamSettings({
  meta,
  onChange,
}: {
  meta: Meta;
  onChange: () => void;
}) {
  const { t: tr, date: formatDate } = useI18n();
  const params = useSearchParams(),
    router = useRouter();
  const tabValue = params.get("tab") || "members";
  const tab = ["members", "invites", "project", "domain", "ai", "web"].includes(
    tabValue,
  )
    ? tabValue
    : "members";
  const assistant = useAssistant();
  const legacyPersonal = tab === "ai" && params.get("scope") === "personal";
  useEffect(() => {
    if (!legacyPersonal) return;
    assistant.openPersonalSettings("ai");
    const query = new URLSearchParams(params.toString());
    query.delete("scope");
    router.replace(`/settings/?${query}`, { scroll: false });
  }, [legacyPersonal]);
  function setTab(next: string) {
    const query = new URLSearchParams(params.toString());
    query.set("tab", next);
    router.replace(`/settings/?${query}`, { scroll: false });
  }
  const [invites, setInvites] = useState<Invite[]>([]),
    [email, setEmail] = useState(""),
    [link, setLink] = useState("");
  const [issuedInvite, setIssuedInvite] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [copied, setCopied] = useState(false);
  const load = useCallback(async () => {
    try {
      setInvites(
        (
          await request<{
            items: Invite[];
          }>("/invites")
        ).items,
      );
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    if (meta.mode !== "local-demo") void load();
  }, [load, meta.mode]);
  async function invite(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setLink("");
    setCopied(false);
    try {
      const v = await request<{
        token: string;
        invite: {
          id: string;
        };
      }>("/invites", {
        method: "POST",
        body: JSON.stringify({
          email,
        }),
      });
      setLink(`${window.location.origin}/invite#invite=${v.token}`);
      setIssuedInvite(v.invite.id);
      setEmail("");
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function revoke(path: string) {
    setBusy(true);
    setError("");
    try {
      await request(path, {
        method: "DELETE",
      });
      if (path === `/invites/${issuedInvite}`) setLink("");
      await load();
      onChange();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function changeRole(id: string, role: string) {
    setBusy(true);
    setError("");
    try {
      await request(`/members/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ role }),
      });
      onChange();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="team-settings-page">
      <nav className="settings-categories" aria-label={tr("团队设置分类")}>
        <button
          type="button"
          aria-current={tab === "members" ? "page" : undefined}
          onClick={() => setTab("members")}
        >
          <Users size={15} />
          {tr("成员")}
        </button>
        <button
          type="button"
          aria-current={tab === "invites" ? "page" : undefined}
          onClick={() => setTab("invites")}
        >
          <Mail size={15} />
          {tr("邀请")}
        </button>
        {(
          [
            ["project", "项目", FolderKanban],
            ["domain", "领域", Tags],
          ] as const
        ).map(([value, label, Icon]) => (
          <button
            key={value}
            type="button"
            aria-current={tab === value ? "page" : undefined}
            onClick={() => setTab(value)}
          >
            <Icon size={15} />
            {tr(label)}
          </button>
        ))}
        <button
          type="button"
          aria-current={tab === "ai" ? "page" : undefined}
          onClick={() => setTab("ai")}
        >
          <MessageSquare size={15} />
          {tr("AI 服务")}
        </button>
        <button
          type="button"
          aria-current={tab === "web" ? "page" : undefined}
          onClick={() => setTab("web")}
        >
          <Globe size={15} />
          {tr("联网服务")}
        </button>
      </nav>
      <div className="settings-panel">
        {tab === "web" && (
          <>
            <h3>{tr("联网服务")}</h3>
            <WebSettings scope="team" />
          </>
        )}
        {tab === "ai" && (
          <>
            <div className="ai-settings-heading">
              <h3>{tr("团队 AI 服务")}</h3>
            </div>
            <AISettings scope="team" />
          </>
        )}
        {(tab === "project" || tab === "domain") && (
          <CatalogManager
            key={tab}
            meta={meta}
            categoryKind={tab}
            onChange={onChange}
          />
        )}
        {tab === "invites" && meta.mode !== "local-demo" && (
          <>
            <h3>{tr("邀请成员")}</h3>
            <form className="invite-form" onSubmit={invite}>
              <label className="sr-only" htmlFor="invite-email">
                {tr("受邀成员邮箱")}
              </label>
              <input
                id="invite-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={tr("输入成员邮箱")}
              />
              <Button type="submit" disabled={busy || !email.trim()} size="sm">
                {busy ? <Loader2 className="animate-spin" /> : <UserPlus />}
                {tr("生成邀请")}
              </Button>
            </form>
            {link && (
              <div className="issued-secret">
                <label htmlFor="invite-link">
                  {tr("邀请链接 · 7 天有效，仅能接受一次")}
                </label>
                <textarea
                  id="invite-link"
                  readOnly
                  rows={3}
                  value={link}
                  onFocus={(e) => e.currentTarget.select()}
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(link);
                      setCopied(true);
                    } catch {
                      setError("请选中邀请链接手动复制");
                    }
                  }}
                >
                  {copied ? <Check /> : <Copy />}
                  {copied ? tr("已复制") : tr("复制邀请链接")}
                </Button>
                <p>{tr("请将链接发给对应成员。完整链接仅此次生成时显示。")}</p>
              </div>
            )}
          </>
        )}
        {tab === "members" && (
          <>
            <div className="settings-section-heading">
              <h2>
                {tr("成员")}
                <span>{meta.members.length}</span>
              </h2>
              {meta.mode !== "local-demo" && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setTab("invites")}
                >
                  <UserPlus />
                  {tr("邀请成员")}
                </Button>
              )}
            </div>
            <div className="management-list">
              {meta.members.map((m) => (
                <div className="management-row" key={m.id}>
                  <span className={`avatar small ${m.color}`}>
                    {m.avatar_data ? (
                      <img src={m.avatar_data} alt="" />
                    ) : (
                      m.name.slice(0, 1)
                    )}
                  </span>
                  <div>
                    <strong>
                      {m.name}
                      {m.id === meta.current_user ? tr("（我）") : ""}
                    </strong>
                    {(meta.mode === "local-demo" || meta.role !== "admin") && (
                      <small>
                        {meta.mode === "local-demo"
                          ? m.role
                          : m.role === "admin"
                            ? tr("管理员")
                            : tr("成员")}
                      </small>
                    )}
                  </div>
                  {meta.mode !== "local-demo" && meta.role === "admin" && (
                    <SelectMenu
                      variant="field"
                      className="member-role-select"
                      label={tr("{0} 的角色", { 0: m.name })}
                      value={m.role}
                      disabled={busy}
                      onChange={(role) => void changeRole(m.id, role)}
                      options={[
                        { value: "member", label: tr("成员") },
                        { value: "admin", label: tr("管理员") },
                      ]}
                    />
                  )}
                  {meta.mode !== "local-demo" &&
                    meta.role === "admin" &&
                    m.role !== "admin" && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() => void revoke(`/members/${m.id}`)}
                      >
                        {tr("移除")}
                      </Button>
                    )}
                </div>
              ))}
            </div>
          </>
        )}
        {tab === "invites" && invites.length > 0 && (
          <>
            <h3>{tr("邀请记录")}</h3>
            <div className="management-list">
              {invites.map((i) => {
                const active =
                  !i.used_at &&
                  !i.revoked_at &&
                  new Date(i.expires_at).getTime() > Date.now();
                return (
                  <div className="management-row" key={i.id}>
                    <div>
                      <strong>{i.email}</strong>
                      <small>
                        {i.used_at
                          ? tr("已加入")
                          : i.revoked_at
                            ? tr("已撤销")
                            : !active
                              ? tr("已过期")
                              : tr("待加入 · {0} 到期", {
                                  0: formatDate(i.expires_at),
                                })}
                      </small>
                    </div>
                    {active && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() => void revoke(`/invites/${i.id}`)}
                      >
                        {tr("撤销")}
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
        {tab === "invites" && meta.mode === "local-demo" && (
          <p className="muted">{tr("演示模式不发送邀请。")}</p>
        )}
        {error && (
          <p className="error-text" role="alert">
            {tr(error)}
          </p>
        )}
      </div>
    </section>
  );
}
