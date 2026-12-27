"use client";

import { useId, useState } from "react";
import { Loader2, Pencil } from "lucide-react";
import { hasBusinessRead, permissionModules, scopeChanges, toggleScope } from "@/lib/credential-scopes";
import { ApiError, request } from "@/lib/types";
import { useI18n } from "./i18n-provider";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "./ui/dialog";

const permissionActions = [["read", "读取"], ["write", "写入"]] as const;
const collaborationScopes = ["reports:read", "reports:write", "todos:read", "todos:write"];

export function ScopeFields({ scopes, original, onChange, busy }: {
  scopes: string[];
  original?: string[];
  onChange: (value: string[]) => void;
  busy: boolean;
}) {
  const { t: tr } = useI18n();
  const helpId = useId();
  return (
    <fieldset className="credential-scope-fields" disabled={busy} aria-describedby={helpId}>
      <legend>
        {tr("权限")}
        <span role="status" className="scope-count">
          {tr("已选 {count} 项", { count: scopes.length })}
        </span>
      </legend>
      <table className="credential-scope-matrix">
        <thead>
          <tr>
            <th scope="col">{tr("模块")}</th>
            <th scope="col">{tr("读取")}</th>
            <th scope="col">{tr("写入")}</th>
          </tr>
        </thead>
        <tbody>
          {permissionModules.map((module) => (
            <tr key={module.write}>
              <th scope="row">
                {tr(module.label)}
                <small>{tr(module.detail)}</small>
              </th>
              {permissionActions.map(([action, label]) => {
                const scope = module[action];
                return (
                  <td key={action} data-change={scope && original && original.includes(scope) !== scopes.includes(scope)
                      ? scopes.includes(scope) ? "add" : "remove"
                      : undefined}>
                    {scope ? (
                      <label className="credential-scope-option">
                        <input
                          type="checkbox"
                          aria-label={tr("{module} · {action}", { module: tr(module.label), action: tr(label) })}
                          checked={scopes.includes(scope)}
                          onChange={(e) => onChange(toggleScope(scopes, module, action, e.target.checked))}
                        />
                      </label>
                    ) : <span className="credential-scope-unavailable">{tr("复用简报或任务的读取权限")}</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p id={helpId} className="credential-scope-help">
        {!hasBusinessRead(scopes) && <strong>{tr("请至少选择一项业务模块的读取权限。")} </strong>}
        {tr("关联工作需有对应模块的读取权限。批量排期需读写任务。凭证不授予删除权限。")}
      </p>
    </fieldset>
  );
}

type EditableToken = { id: string; name: string; prefix: string; scopes: string[] };

export function EditPermissions({ token, disabled, saved, reload, onSave }: {
  token: EditableToken;
  disabled: boolean;
  saved: boolean;
  reload: () => Promise<void>;
  onSave: (scopes: string[]) => void;
}) {
  const { t: tr } = useI18n();
  const [draft, setDraft] = useState<{ original: string[]; scopes: string[] } | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const stale = error instanceof ApiError && [404, 409].includes(error.status);
  const scopes = draft?.scopes ?? token.scopes;
  const { added, removed, changed } = scopeChanges(draft?.original ?? token.scopes, scopes);
  const canSave = draft && changed && hasBusinessRead(scopes) && (!added.length || confirmed)
    && !stale && !busy && !disabled;

  function update(scopes: string[]) {
    if (!draft || busy || stale) return;
    setConfirmed(false);
    setError(null);
    setDraft({ ...draft, scopes });
  }

  async function save() {
    if (!draft || !canSave) return;
    setBusy(true);
    setError(null);
    try {
      const result = await request<{ id: string; scopes: string[] }>("/tokens/" + token.id, {
        method: "PATCH",
        body: JSON.stringify({
          scopes,
          expected_scopes: draft.original,
          confirm_expansion: confirmed,
        }),
      });
      onSave(result.scopes);
      setDraft(null);
    } catch (e) {
      setError(e as Error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={!!draft} onOpenChange={(open) => {
      if (busy) return;
      setConfirmed(false);
      setError(null);
      setDraft(open ? { original: token.scopes, scopes: token.scopes } : null);
    }}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" disabled={disabled}>
          <Pencil />
          <span aria-live="polite">{saved ? tr("权限已保存") : tr("编辑权限")}</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="info-dialog credential-edit-dialog">
        <div>
          <DialogTitle className="modal-title">{tr("编辑权限")}</DialogTitle>
          <DialogDescription className="modal-description">
            {token.name} · {token.prefix}… · {tr("密钥和有效期保持不变")}
          </DialogDescription>
        </div>
        <div className="credential-edit-body">
          <ScopeFields scopes={scopes} original={draft?.original} onChange={update} busy={busy || stale} />
          {!collaborationScopes.every((scope) => scopes.includes(scope)) && (
            <Button variant="ghost" size="sm" disabled={busy || stale}
              onClick={() => update([...new Set([...scopes, ...collaborationScopes])])}>
              {tr("补齐简报和任务读写权限")}
            </Button>
          )}
        </div>
        {added.length > 0 && !stale && (
          <label className="credential-replacement">
            <input type="checkbox" checked={confirmed} disabled={busy}
              onChange={(event) => setConfirmed(event.target.checked)} />
            {tr("我确认所有使用此凭证的 Agent 都将获得新增权限。")}
          </label>
        )}
        {error && <p role="alert" className="error-text">{tr(error.message)}</p>}
        <div className="credential-dialog-actions">
          <span role="status">
            {changed && tr("新增 {added} 项，移除 {removed} 项", {
              added: added.length, removed: removed.length,
            })}
          </span>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setDraft(null)}>
            {tr("取消")}
          </Button>
          {stale ? (
            <Button size="sm" onClick={() => { setDraft(null); void reload(); }}>
              {tr("重新读取")}
            </Button>
          ) : (
            <Button size="sm" disabled={!canSave} onClick={() => void save()}>
              {busy && <Loader2 className="animate-spin" />}
              {tr("保存权限")}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
