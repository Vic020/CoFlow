"use client";

import { useState } from "react";
import { ArrowUpRight, Check, Copy } from "lucide-react";
import type { AIMCP } from "@/lib/assistant";
import { useI18n } from "./i18n-provider";
import { Button } from "./ui/button";
import { SelectMenu } from "./ui/select-menu";

function CallbackAddress() {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const url = window.location.origin + "/api/v1/assistant/mcp/oauth/callback";
  return (
    <div className="ai-oauth-callback">
      <span>{t("在服务商处登记回调地址")}</span>
      <code>{url}</code>
      <Button
        size="sm"
        variant="outline"
        type="button"
        onClick={async (e) => {
          const field = e.currentTarget.previousElementSibling;
          try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
          } catch {
            if (field) window.getSelection()?.selectAllChildren(field);
          }
        }}
      >
        {copied ? <Check /> : <Copy />}
        {t(copied ? "已复制" : "复制")}
      </Button>
    </div>
  );
}

export function MCPForm({
  initial,
  admin,
  busy,
  onSave,
  onCancel,
}: {
  initial: AIMCP;
  admin: boolean;
  busy: boolean;
  onSave: (draft: AIMCP) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(initial);
  const oauth = draft.auth_type === "oauth";
  const set = (fields: Partial<AIMCP>) =>
    setDraft((prev) => ({ ...prev, ...fields }));
  return (
    <form
      className="ai-manager-form ai-mcp-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) onSave(draft);
      }}
    >
      <fieldset disabled={busy} className="ai-config-fields">
        <div className="ai-form-grid">
          <label>
            {t("名称")}
            <input
              required
              maxLength={120}
              value={draft.name}
              onChange={(e) => set({ name: e.target.value })}
            />
          </label>
          <label>
            {t("范围")}
            <SelectMenu
              label={t("范围")}
              variant="field"
              disabled={busy || !!initial.id}
              value={draft.scope}
              options={[
                { value: "personal", label: t("个人") },
                ...(admin ? [{ value: "team", label: t("团队共用") }] : []),
              ]}
              onChange={(v) => set({ scope: v as AIMCP["scope"] })}
            />
          </label>
        </div>
        <label>
          {t("MCP 服务地址")}
          <input
            required
            maxLength={2048}
            type="url"
            value={draft.url}
            placeholder="https://example.com/mcp"
            onChange={(e) => set({ url: e.target.value })}
          />
        </label>
        <label>
          {t("授权方式")}
          <SelectMenu
            label={t("授权方式")}
            variant="field"
            disabled={busy}
            value={draft.auth_type || "bearer"}
            options={[
              { value: "oauth", label: t("OAuth 浏览器授权") },
              { value: "bearer", label: t("Bearer 令牌或免认证") },
            ]}
            onChange={(v) =>
              set({ auth_type: v as AIMCP["auth_type"], token: "" })
            }
          />
        </label>
        {oauth ? (
          <>
            <CallbackAddress />
            <label>
              {t("公开客户端 ID")}
              <input
                required
                maxLength={512}
                autoComplete="off"
                spellCheck={false}
                value={draft.oauth_client_id || ""}
                onChange={(e) => set({ oauth_client_id: e.target.value })}
              />
            </label>
            <label>
              {t("权限范围（可选，空格分隔）")}
              <input
                maxLength={512}
                autoComplete="off"
                placeholder="offline_access"
                value={draft.oauth_scope || ""}
                onChange={(e) => set({ oauth_scope: e.target.value })}
              />
            </label>
            <label>
              {t("授权服务器地址（可选）")}
              <input
                type="url"
                maxLength={2048}
                autoComplete="off"
                placeholder={t("留空自动发现")}
                value={draft.oauth_issuer || ""}
                onChange={(e) => set({ oauth_issuer: e.target.value })}
              />
            </label>
            {draft.scope === "team" && (
              <small>{t("团队成员将通过此授权使用你批准的只读工具。")}</small>
            )}
          </>
        ) : (
          <>
            <label>
              {t("访问令牌（可选）")}
              <input
                type="password"
                autoComplete="new-password"
                maxLength={6000}
                value={draft.token || ""}
                onChange={(e) => set({ token: e.target.value })}
                placeholder={
                  initial.id &&
                  initial.url === draft.url &&
                  initial.auth_type !== "oauth"
                    ? t("留空保留现有令牌")
                    : undefined
                }
              />
            </label>
            {initial.id && initial.url !== draft.url && (
              <small>{t("地址变更后需重新填写令牌。")}</small>
            )}
          </>
        )}
      </fieldset>
      {initial.id && <small>{t("修改连接会清除原工具授权。")}</small>}
      <div className="ai-form-actions">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={onCancel}
        >
          {t("取消")}
        </Button>
        <Button type="submit" size="sm" disabled={busy}>
          {t(oauth ? "保存并授权" : "保存")}
          {oauth && <ArrowUpRight />}
        </Button>
      </div>
    </form>
  );
}
