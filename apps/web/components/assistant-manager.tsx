"use client";
import { useCallback, useEffect, useState, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { useAssistant } from "./assistant-provider";
import { useAuth } from "./auth-gate";
import { useI18n } from "./i18n-provider";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "./ui/dialog";
import { Button } from "./ui/button";
import { ActionMenu } from "./ui/action-menu";
import { ContentSkeleton, LoadingStatus } from "./ui/loading-status";
import { SelectMenu } from "./ui/select-menu";
import { civilDay } from "@/lib/calendar";
import { request } from "@/lib/types";
import { publicDemo } from "@/lib/runtime";
import {
  templateTitle,
  templateDescription,
  templateParameterLabel,
} from "@/lib/assistant";
import type {
  AIConversation,
  AITemplate,
  AIJob,
  AIRun,
  AIMCP,
} from "@/lib/assistant";
import { TemplateParameters } from "./template-parameters";
import { operationActive, unreadFailureConversationIDs } from "@/lib/ai-operations";
import { AssistantOperations, OperationBadge } from "./assistant-operations";
import { assistantHeaders, budgetLabel, canUseMCP, mcpAuthorizationURL, mcpDraft, mcpOAuthState } from "@/lib/assistant-access";
import { MCPForm } from "./assistant-mcp-form";
import { ArrowUpRight, CircleAlert, Plus, RefreshCw, Search } from "lucide-react";

type Page = "history" | "templates" | "jobs" | "mcp" | "operations";
export type AssistantToolsPage = Exclude<Page, "history" | "operations">;
export function AssistantTools({
  page,
  mcpReturn,
  onClose,
}: {
  page: AssistantToolsPage;
  mcpReturn?: string;
  onClose: () => void;
}) {
  return page === "templates" ? (
    <TemplateManager onClose={onClose} />
  ) : page === "jobs" ? (
    <JobsManager onClose={onClose} />
  ) : (
    <MCPManager oauthReturn={mcpReturn} />
  );
}
const tools = [
  "read_context_tree",
  "find_context",
  "read_context",
  "read_delegations",
  "propose_context",
  "read_workspace",
  "read_handoff",
  "read_changes",
  "propose_task_change",
  "find_todos",
  "find_reports",
  "read_calendar",
  "read_calendar_event",
  "read_milestones",
  "propose_milestone",
  "read_todo",
  "read_report",
  "propose_todo",
  "propose_schedule",
  "propose_report",
];
export function AssistantManager({
  page,
  onClose,
}: {
  page: Page;
  onClose: () => void;
}) {
  const ai = useAssistant(),
    { t: tr } = useI18n();
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="ai-manager">
        <DialogTitle>{tr("任务与工具")}</DialogTitle>
        <DialogDescription>
          {tr("历史、模板和授权执行统一管理。")}
        </DialogDescription>
        <div className="ai-manager-tabs">
          {(
            [
              ["operations", "运行任务"],
              ["history", "历史对话"],
              ["templates", "任务模板"],
              ["jobs", "定时任务"],
              ["mcp", "MCP 连接"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={page === id}
              onClick={() => ai.setManager(id)}
            >
              {tr(label)}
              {id === "operations" && <OperationBadge />}
            </button>
          ))}
        </div>
        {page === "operations" ? (
          <AssistantOperations onOpen={onClose} />
        ) : page === "history" ? (
          <AssistantHistory onClose={onClose} />
        ) : page === "templates" ? (
          <TemplateManager onClose={onClose} />
        ) : page === "jobs" ? (
          <JobsManager onClose={onClose} />
        ) : (
          <MCPManager />
        )}
      </DialogContent>
    </Dialog>
  );
}
function useOperation() {
  const [pending, setPending] = useState(0),
    [settled, setSettled] = useState(false),
    [error, setError] = useState("");
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const run = async (fn: () => Promise<void>) => {
    if (!mounted.current) return;
    setPending((n) => n + 1);
    setError("");
    try {
      await fn();
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
    } finally {
      if (mounted.current) {
        setPending((n) => Math.max(0, n - 1));
        setSettled(true);
      }
    }
  };
  return { busy: pending > 0, settled, error, run };
}
function Feedback({
  busy,
  error,
  showProgress = true,
}: {
  busy: boolean;
  error: string;
  showProgress?: boolean;
}) {
  const { t: tr } = useI18n();
  return (
    <>
      <LoadingStatus
        active={busy && showProgress}
        className="ai-manager-loading"
      />
      {error && (
        <p role="alert" className="error-text">
          {tr(error)}
        </p>
      )}
    </>
  );
}
export function AssistantHistory({
  onClose = () => {},
  inline = false,
  highlightCurrent = true,
}: {
  onClose?: () => void;
  inline?: boolean;
  highlightCurrent?: boolean;
}) {
  const ai = useAssistant(),
    { t: tr, locale, timeZone } = useI18n(),
    op = useOperation();
  const [q, setQ] = useState(""),
    [state, setState] = useState("active"),
    [items, setItems] = useState<AIConversation[]>(() => ai.conversations),
    [cursor, setCursor] = useState(""),
    [edit, setEdit] = useState<AIConversation | null>(null),
    [action, setAction] = useState(""),
    [title, setTitle] = useState("");
  const searchSequence = useRef(0);
  const load = useCallback(
    async (more = "") => {
      const sequence = ++searchSequence.current;
      const v = await request<{ items: AIConversation[]; next_cursor: string }>(
        `/assistant/conversations?${new URLSearchParams({ q, state, cursor: more })}`,
      );
      if (sequence !== searchSequence.current) return;
      setItems((xs) => (more ? [...xs, ...v.items] : v.items));
      setCursor(v.next_cursor || "");
    },
    [q, state],
  );
  useEffect(() => {
    if (!q) {
      void op.run(() => load());
      return;
    }
    const t = setTimeout(() => void op.run(() => load()), 250);
    return () => clearTimeout(t);
  }, [load, ai.conversations]);
  useEffect(() => {
    if (q || state !== "active") return;
    setItems((xs) => {
      const map = new Map(
        xs.filter((c) => !c.archived_at && !c.deleted_at).map((c) => [c.id, c]),
      );
      ai.conversations.forEach((c) => map.set(c.id, c));
      return [...map.values()].sort(
        (a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at),
      );
    });
  }, [ai.conversations, q, state]);
  const running = ai.busy || ai.operations.some(operationActive);
  const failedThreads = unreadFailureConversationIDs(
    ai.operations,
    ai.failedChats,
    ai.unreadFailures,
  );
  useEffect(() => {
    if (!running) return;
    const first = setTimeout(() => void load().catch(() => {}), 350);
    const timer = setInterval(() => void load().catch(() => {}), 3000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [running, load]);
  function group(c: AIConversation) {
    const day = civilDay(c.updated_at, timeZone),
      today = civilDay(new Date(), timeZone);
    if (day === today) return tr("今天");
    const yesterday = new Date(`${today}T12:00:00Z`);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    return day === yesterday.toISOString().slice(0, 10)
      ? tr("昨天")
      : tr("更早");
  }

  return (
    <div className="ai-manager-body" aria-busy={op.busy}>
      <div className="ai-manager-row">
        <label className="ai-search">
          <Search size={14} />
          <input
            aria-label={tr("搜索会话")}
            placeholder={tr("搜索会话")}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <SelectMenu
          label={tr("历史状态")}
          value={state}
          onChange={(v) => {
            setState(v);
            setItems([]);
            setCursor("");
          }}
          options={[
            { value: "active", label: tr("进行中") },
            { value: "archived", label: tr("已归档") },
            { value: "deleted", label: tr("回收站") },
          ]}
        />
      </div>
      <Feedback {...op} showProgress={items.length > 0} />
      {!items.length && (!op.settled || op.busy) && !op.error && (
        <ContentSkeleton />
      )}
      {!items.length && op.settled && !op.busy && !op.error && (
        <p className="muted">{tr("还没有对话")}</p>
      )}
      {items.map((c, i) => (
        <div key={c.id}>
          {(i === 0 || group(c) !== group(items[i - 1])) && (
            <h4 className="ai-history-group">{group(c)}</h4>
          )}
          <div
            className={`ai-management-item${highlightCurrent && ai.current?.id === c.id ? " is-current" : ""}`}
          >
            <button
              aria-current={
                highlightCurrent && ai.current?.id === c.id ? "page" : undefined
              }
              type="button"
              title={failedThreads.has(c.id) ? tr("有未读失败任务") + " · " + c.title : c.title}
              disabled={op.busy || ai.busy || state === "deleted"}
              onClick={() =>
                void op.run(async () => {
                  await ai.openConversation(c.id);
                  onClose();
                })
              }
            >
              <strong>
                {failedThreads.has(c.id) && (
                  <CircleAlert className="ai-history-failure" size={13} role="img" aria-label={tr("有未读失败任务")} />
                )}
                {c.title}
              </strong>
              {!inline && (
                <small>
                  {new Date(c.updated_at).toLocaleString(locale, { timeZone })}
                </small>
              )}
            </button>
            <ActionMenu label={tr("更多操作") + " · " + c.title} className="ai-history-options">
              {(state === "deleted"
                ? [["restore", "恢复"]]
                : state === "archived"
                  ? [
                      ["unarchive", "取消归档"],
                      ["delete", "删除"],
                    ]
                  : [
                      ["rename", "重命名"],
                      ["archive", "归档"],
                      ["delete", "删除"],
                    ]
              ).map(([a, label]) => (
                <button
                  key={a}
                  type="button"
                  role="menuitem"
                  disabled={op.busy}
                  onClick={() => {
                    setEdit(c);
                    setAction(a);
                    setTitle(c.title);
                  }}
                >
                  {tr(label)}
                </button>
              ))}
            </ActionMenu>
          </div>
        </div>
      ))}
      {cursor && (
        <Button
          variant="ghost"
          disabled={op.busy}
          onClick={() => void op.run(() => load(cursor))}
        >
          {tr("加载更多")}
        </Button>
      )}
      {edit && (
        <div className="ai-inline-confirm">
          <strong>
            {tr(
              action === "rename"
                ? "重命名"
                : action === "delete"
                  ? "移入回收站？"
                  : "确认更改会话状态？",
            )}
          </strong>
          {action === "rename" && (
            <input
              aria-label={tr("会话标题")}
              value={title}
              maxLength={180}
              onChange={(e) => setTitle(e.target.value)}
            />
          )}
          <div>
            <Button
              size="sm"
              disabled={op.busy}
              onClick={() =>
                void op.run(async () => {
                  await request(`/assistant/conversations/${edit.id}`, {
                    method: "PATCH",
                    body: JSON.stringify({
                      action,
                      title,
                      expected_revision: edit.revision,
                    }),
                  });
                  if (ai.current?.id === edit.id) {
                    if (action === "rename") await ai.openConversation(edit.id);
                    else if (action === "archive" || action === "delete")
                      ai.newConversation();
                  }
                  setEdit(null);
                  await load();
                })
              }
            >
              {tr("确认")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEdit(null)}>
              {tr("取消")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
function TemplateManager({ onClose }: { onClose: () => void }) {
  const ai = useAssistant(),
    { t: tr } = useI18n(),
    auth = useAuth(),
    op = useOperation();
  const [items, setItems] = useState<AITemplate[]>([]),
    [edit, setEdit] = useState<AITemplate | null>(null),
    [selected, setSelected] = useState<AITemplate | null>(null),
    [parameters, setParameters] = useState<Record<string, string>>({}),
    [parameterText, setParameterText] = useState("");
  const admin = auth.me?.role === "admin";
  async function load() {
    const v = await request<{ items: AITemplate[] }>("/assistant/templates");
    setItems(v.items);
  }
  useEffect(() => {
    void op.run(load);
  }, []);
  const fresh = (): AITemplate => ({
    id: "",
    scope: "personal",
    title: "",
    description: "",
    instructions: "",
    parameters: [],
    tools: tools.slice(0, 6),
    version: 0,
    revision: 0,
    editable: true,
  });
  return (
    <div className="ai-manager-body" aria-busy={op.busy}>
      <Feedback
        {...op}
        showProgress={items.length > 0 || !!edit || !!selected}
      />
      {!edit && !selected && (
        <>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setEdit(fresh());
              setParameterText("");
            }}
          >
            <Plus size={14} />
            {tr("新建模板")}
          </Button>
          {!items.length && (!op.settled || op.busy) && !op.error && (
            <ContentSkeleton />
          )}
          {items.map((t) => (
            <div className="ai-management-item" key={t.id}>
              <button
                type="button"
                onClick={() => {
                  setSelected(t);
                  setParameters({});
                }}
              >
                <strong>
                  {templateTitle(t, tr)}{" "}
                  <small>
                    v{t.version} ·{" "}
                    {tr(
                      t.scope === "builtin"
                        ? "内置"
                        : t.scope === "team"
                          ? "团队共用"
                          : "个人",
                    )}
                  </small>
                </strong>
                <small>{templateDescription(t, tr)}</small>
              </button>
              {t.editable && (
                <button
                  type="button"
                  onClick={() => {
                    setEdit({ ...t });
                    setParameterText(
                      t.parameters.map((p) => p.name).join(", "),
                    );
                  }}
                >
                  {tr("编辑")}
                </button>
              )}
            </div>
          ))}
        </>
      )}
      {selected && (
        <>
          <h3>
            {templateTitle(selected, tr)} · v{selected.version}
          </h3>
          <p className="ai-template-preview">{selected.instructions}</p>
          <TemplateParameters
            template={selected}
            values={parameters}
            onChange={setParameters}
          />
          <small>
            {tr("工具范围")}: {selected.tools.join(", ")}
          </small>
          <div className="ai-manager-row">
            <Button
              size="sm"
              disabled={
                ai.busy ||
                selected.parameters.some(
                  (p) => p.required && !parameters[p.name]?.trim(),
                )
              }
              onClick={() => {
                onClose();
                void ai.startTemplate(selected, parameters);
              }}
            >
              {tr("使用并开始会话")}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setSelected(null)}>
              {tr("返回")}
            </Button>
          </div>
        </>
      )}
      {edit && (
        <form
          className="ai-manager-form"
          onSubmit={(e) => {
            e.preventDefault();
            void op.run(async () => {
              const params = parameterText
                .split(",")
                .map((v) => v.trim())
                .filter(Boolean)
                .map((name) => ({
                  name,
                  label:
                    edit.parameters.find((p) => p.name === name)?.label || name,
                  required:
                    edit.parameters.find((p) => p.name === name)?.required ||
                    false,
                }));
              await request("/assistant/templates", {
                method: "POST",
                body: JSON.stringify({ ...edit, parameters: params }),
              });
              setEdit(null);
              await load();
            });
          }}
        >
          <label>
            {tr("名称")}
            <input
              required
              value={edit.title}
              maxLength={180}
              onChange={(e) => setEdit({ ...edit, title: e.target.value })}
            />
          </label>
          <SelectMenu
            label={tr("范围")}
            value={edit.scope}
            disabled={!!edit.id}
            options={[
              { value: "personal", label: tr("个人") },
              ...(admin ? [{ value: "team", label: tr("团队共用") }] : []),
            ]}
            onChange={(v) =>
              setEdit({ ...edit, scope: v as AITemplate["scope"] })
            }
          />
          <label>
            {tr("说明")}
            <input
              value={edit.description}
              maxLength={500}
              onChange={(e) =>
                setEdit({ ...edit, description: e.target.value })
              }
            />
          </label>
          <label>
            {tr("参数名（逗号分隔）")}
            <input
              value={parameterText}
              placeholder="project, period"
              onChange={(e) => setParameterText(e.target.value)}
            />
          </label>
          <fieldset>
            <legend>{tr("必填参数")}</legend>
            {parameterText
              .split(",")
              .map((n) => n.trim())
              .filter(Boolean)
              .map((name) => (
                <label key={name} className="ai-check">
                  <input
                    type="checkbox"
                    checked={
                      edit.parameters.find((p) => p.name === name)?.required ||
                      false
                    }
                    onChange={(e) =>
                      setEdit({
                        ...edit,
                        parameters: [
                          ...edit.parameters.filter((p) => p.name !== name),
                          { name, label: name, required: e.target.checked },
                        ],
                      })
                    }
                  />
                  {name}
                </label>
              ))}
          </fieldset>
          <label>
            {tr("模板指令")}
            <textarea
              required
              rows={6}
              maxLength={12000}
              value={edit.instructions}
              onChange={(e) =>
                setEdit({ ...edit, instructions: e.target.value })
              }
              placeholder={tr("使用 {{project}} 引用参数")}
            />
          </label>
          <fieldset>
            <legend>{tr("工具范围")}</legend>
            {tools.map((t) => (
              <label className="ai-check" key={t}>
                <input
                  type="checkbox"
                  checked={edit.tools.includes(t)}
                  onChange={(e) =>
                    setEdit({
                      ...edit,
                      tools: e.target.checked
                        ? [...edit.tools, t]
                        : edit.tools.filter((v) => v !== t),
                    })
                  }
                />
                {t}
              </label>
            ))}
          </fieldset>
          <small>{tr("保存生成新版本，旧会话与定时任务保持原版本。")}</small>
          <div className="ai-manager-row">
            <Button size="sm" disabled={op.busy} type="submit">
              {tr("保存新版本")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEdit(null)}>
              {tr("取消")}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
function JobsManager({ onClose }: { onClose: () => void }) {
  const ai = useAssistant(),
    { t: tr, locale, timeZone } = useI18n(),
    params = useSearchParams(),
    op = useOperation();
  const [items, setItems] = useState<AIJob[]>([]),
    [templates, setTemplates] = useState<AITemplate[]>([]),
    [edit, setEdit] = useState<AIJob | null>(null),
    [runs, setRuns] = useState<AIRun[] | null>(null),
    [runTitle, setRunTitle] = useState(""),
    [preview, setPreview] = useState("");
  useEffect(() => {
    let alive = true;
    setPreview("");
    if (!edit) return;
    const t = setTimeout(() => {
      void request<{ next_run_at: string }>(
        `/assistant/jobs/preview?${new URLSearchParams({ timezone: edit.timezone, local_time: edit.local_time, weekdays: edit.weekdays.join(",") })}`,
      )
        .then((v) => {
          if (alive) setPreview(v.next_run_at);
        })
        .catch(() => {});
    }, 200);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [edit?.timezone, edit?.local_time, JSON.stringify(edit?.weekdays)]);
  async function load() {
    const [j, t] = await Promise.all([
      request<{ items: AIJob[] }>("/assistant/jobs"),
      request<{ items: AITemplate[] }>("/assistant/templates"),
    ]);
    setItems(j.items);
    setTemplates(t.items);
  }
  useEffect(() => {
    void op.run(load);
  }, []);
  function fresh(): AIJob {
    return {
      id: "",
      title: "",
      config_id: ai.configID,
      config_revision: 0,
      template: ai.template || templates[0],
      parameters: ai.parameters,
      context: {
        page: "/assistant",
        project: params.get("project") || "",
        domain: params.get("domain") || "",
        member: params.get("member") || "",
        timezone: timeZone,
      },
      prompt:
        ai.input ||
        tr("检查所选范围的进度和阻塞，引用来源，有交付时准备简报草稿。"),
      locale,
      timezone: timeZone,
      local_time: "09:00",
      weekdays: [1, 2, 3, 4, 5],
      publish: false,
      enabled: true,
      revision: 0,
      next_run_at: "",
    };
  }
  return (
    <div className="ai-manager-body" aria-busy={op.busy}>
      <Feedback
        {...op}
        showProgress={items.length > 0 || !!edit || runs !== null}
      />
      {publicDemo && (
        <p className="muted">{tr("演示仅保存配置，不执行定时任务。")}</p>
      )}
      {!edit && runs === null && (
        <>
          <Button
            size="sm"
            variant="outline"
            disabled={!ai.configured || !templates.length || !ai.configID}
            onClick={() => setEdit(fresh())}
          >
            <Plus size={14} />
            {tr("新建定时任务")}
          </Button>
          {!items.length && (!op.settled || op.busy) && !op.error && (
            <ContentSkeleton />
          )}
          {items.length === 0 && op.settled && !op.busy && !op.error && (
            <p className="muted">{tr("尚无定时任务")}</p>
          )}
          {items.map((j) => (
            <div className="ai-management-item" key={j.id}>
              <button type="button" onClick={() => setEdit(j)}>
                <strong>
                  {j.title} · {tr(j.enabled ? "已启用" : "已暂停")}
                  {j.last_run_state && ` · ${tr(j.last_run_state)}`}
                </strong>
                <small>
                  {new Date(j.next_run_at).toLocaleString(locale, {
                    timeZone: j.timezone,
                  })}{" "}
                  · {j.timezone} · {templateTitle(j.template, tr)} v
                  {j.template.version}
                </small>
              </button>
              <div className="ai-item-actions">
                <button
                  type="button"
                  disabled={op.busy}
                  onClick={() =>
                    void op.run(async () => {
                      const v = await request<{ items: AIRun[] }>(
                        `/assistant/jobs/${j.id}/runs`,
                      );
                      setRuns(v.items);
                      setRunTitle(j.title);
                    })
                  }
                >
                  {tr("执行记录")}
                </button>
                <button
                  type="button"
                  disabled={op.busy}
                  onClick={() =>
                    void op.run(async () => {
                      if (j.enabled)
                        await request(`/assistant/jobs/${j.id}`, {
                          method: "PATCH",
                          body: JSON.stringify({
                            expected_revision: j.revision,
                          }),
                        });
                      else
                        await request("/assistant/jobs", {
                          method: "POST",
                          body: JSON.stringify({ ...j, enabled: true }),
                        });
                      await load();
                    })
                  }
                >
                  {tr(j.enabled ? "暂停" : "恢复")}
                </button>
              </div>
            </div>
          ))}
        </>
      )}
      {runs !== null && (
        <>
          <h3>{runTitle}</h3>
          {!runs.length && <p>{tr("暂无执行记录")}</p>}
          {runs.map((r) => (
            <div className="ai-management-item" key={r.id}>
              <div>
                <strong>
                  {tr(r.state)} ·{" "}
                  {new Date(r.scheduled_at).toLocaleString(locale, {
                    timeZone,
                  })}
                </strong>
                <small>{r.message}</small>
              </div>
              {r.conversation_id && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    void op.run(async () => {
                      await ai.openConversation(r.conversation_id!);
                      onClose();
                    })
                  }
                >
                  {tr("查看结果")}
                </Button>
              )}
            </div>
          ))}
          <Button variant="ghost" size="sm" onClick={() => setRuns(null)}>
            {tr("返回")}
          </Button>
        </>
      )}
      {edit && (
        <form
          className="ai-manager-form"
          onSubmit={(e) => {
            e.preventDefault();
            void op.run(async () => {
              await request("/assistant/jobs", {
                method: "POST",
                body: JSON.stringify(edit),
              });
              setEdit(null);
              await load();
            });
          }}
        >
          <label>
            {tr("名称")}
            <input
              required
              value={edit.title}
              maxLength={180}
              onChange={(e) => setEdit({ ...edit, title: e.target.value })}
            />
          </label>
          <SelectMenu
            label={tr("AI 配置与模型")}
            value={edit.config_id}
            onOpen={() => { if (ai.ready && !publicDemo) void ai.refresh(true); }}
            options={ai.configs
              .filter((c) => c.verified_at)
              .map((c) => ({ value: c.id, label: `${c.name} · ${c.model}`, description: budgetLabel(c, tr) }))}
            onChange={(v) => setEdit({ ...edit, config_id: v })}
          />
          <SelectMenu
            label={tr("任务模板")}
            value={`${edit.template.id}:${edit.template.version}`}
            options={[
              edit.template,
              ...templates.filter(
                (t) =>
                  t.id !== edit.template.id ||
                  t.version !== edit.template.version,
              ),
            ].map((t) => ({
              value: `${t.id}:${t.version}`,
              label: `${templateTitle(t, tr)} · v${t.version}`,
            }))}
            onChange={(v) => {
              const t = templates.find((t) => `${t.id}:${t.version}` === v);
              if (t) setEdit({ ...edit, template: t, parameters: {} });
            }}
          />
          <TemplateParameters
            template={edit.template}
            values={edit.parameters || {}}
            onChange={(parameters) => setEdit({ ...edit, parameters })}
          />
          <label>
            {tr("请求")}
            <textarea
              required
              maxLength={6000}
              rows={4}
              value={edit.prompt}
              onChange={(e) => setEdit({ ...edit, prompt: e.target.value })}
            />
          </label>
          <div className="ai-manager-row">
            <label>
              {tr("运行时间")}
              <input
                type="time"
                required
                value={edit.local_time}
                onChange={(e) =>
                  setEdit({ ...edit, local_time: e.target.value })
                }
              />
            </label>
            <label>
              {tr("时区")}
              <input
                required
                value={edit.timezone}
                onChange={(e) => setEdit({ ...edit, timezone: e.target.value })}
              />
            </label>
          </div>
          <div className="ai-weekdays">
            {[0, 1, 2, 3, 4, 5, 6].map((d) => (
              <label className="ai-check" key={d}>
                <input
                  type="checkbox"
                  checked={edit.weekdays.includes(d)}
                  onChange={(e) =>
                    setEdit({
                      ...edit,
                      weekdays: e.target.checked
                        ? [...edit.weekdays, d]
                        : edit.weekdays.filter((x) => x !== d),
                    })
                  }
                />
                {new Intl.DateTimeFormat(locale, {
                  weekday: "short",
                  timeZone: "UTC",
                }).format(new Date(Date.UTC(2026, 10, 1 + d)))}
              </label>
            ))}
          </div>
          <small>
            {tr(
              "范围沿用创建时的项目、领域和负责人筛选。无变化不重复产出；默认只读和草稿。",
            )}
          </small>
          <label className="ai-check">
            <input
              type="checkbox"
              checked={edit.publish}
              onChange={(e) => setEdit({ ...edit, publish: e.target.checked })}
            />
            {tr("授权自动发布简报到本团队 Timeline")}
          </label>
          <label className="ai-check">
            <input
              type="checkbox"
              checked={edit.enabled}
              onChange={(e) => setEdit({ ...edit, enabled: e.target.checked })}
            />
            {tr("启用定时任务")}
          </label>
          <small>
            {tr("保存即确认所选模型、数据范围、模板版本与授权。")}
            {preview && (
              <span>
                {tr("下次运行")}:{" "}
                {new Date(preview).toLocaleString(locale, {
                  timeZone: edit.timezone,
                })}{" "}
                · {edit.timezone}
              </span>
            )}
          </small>
          <div className="ai-manager-row">
            <Button
              size="sm"
              disabled={op.busy || !edit.weekdays.length}
              type="submit"
            >
              {tr("确认保存")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEdit(null)}>
              {tr("取消")}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
function MCPManager({ oauthReturn }: { oauthReturn?: string }) {
  const ai = useAssistant(),
    auth = useAuth(),
    { t: tr, date } = useI18n(),
    op = useOperation();
  const [items, setItems] = useState<AIMCP[]>([]),
    [edit, setEdit] = useState<AIMCP | null>(null),
    [approval, setApproval] = useState<AIMCP | null>(null),
    [names, setNames] = useState<string[]>([]),
    [removing, setRemoving] = useState<{
      item: AIMCP;
      action: "disconnect" | "revoke";
    }>(),
    [notice, setNotice] = useState(
      oauthReturn === "failed"
        ? "授权失败或已过期。请核对回调地址和客户端 ID，重新发起浏览器授权。"
        : oauthReturn === "cancelled"
          ? "已取消授权"
          : "",
    ),
    [now, setNow] = useState(() => Date.now());
  const admin = auth.me?.role === "admin";
  const headers = assistantHeaders(auth.me);
  const demo = publicDemo || auth.mode !== "team" || !headers;
  const mounted = useRef(true);
  const current = useRef(ai);
  current.current = ai;
  function reconcile(next: AIMCP[]) {
    if (!mounted.current) return;
    setItems(next);
    setNow(Date.now());
    const active = current.current.mcpIDs.filter((id) =>
      next.some((c) => c.id === id && canUseMCP(c)),
    );
    if (active.length < current.current.mcpIDs.length)
      current.current.setMCPIDs(active);
  }
  async function load(signal?: AbortSignal) {
    const v = await request<{ items: AIMCP[] }>("/assistant/mcp", {
      headers,
      signal,
      cache: "no-store",
    });
    if (!signal?.aborted) reconcile(v.items);
  }
  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    if (!demo)
      void op.run(async () => {
        try {
          await load(controller.signal);
        } catch (e) {
          if (!controller.signal.aborted) throw e;
        }
      });
    return () => {
      mounted.current = false;
      controller.abort();
    };
  }, [demo]);
  useEffect(() => {
    const next = Math.min(
      ...items
        .map((c) =>
          c.oauth_status === "connected" && c.oauth_expires_at
            ? Date.parse(c.oauth_expires_at)
            : Infinity,
        )
        .filter((at) => at > now),
    );
    if (Number.isFinite(next)) {
      const timer = window.setTimeout(
        () => reconcile(items),
        Math.min(2147483647, next - Date.now() + 1),
      );
      return () => window.clearTimeout(timer);
    }
  }, [items, now]);
  if (demo)
    return (
      <div className="ai-manager-body">
        <p className="muted">{tr("离线演示不连接外部 MCP 或保存令牌")}</p>
      </div>
    );

  const post = <T,>(path: string, body: unknown) =>
    request<T>("/assistant/mcp" + path, {
      headers,
      method: "POST",
      body: JSON.stringify(body),
    });
  async function authorize(c: AIMCP) {
    const result = await post<{ authorization_url: string }>(
      `/${c.id}/oauth/start`,
      { expected_revision: c.revision },
    );
    if (mounted.current)
      window.location.assign(mcpAuthorizationURL(result.authorization_url));
  }
  function run(fn: () => Promise<void>) {
    if (op.busy) return;
    setNotice("");
    void op.run(fn);
  }
  function manage(c: AIMCP, action: "disconnect" | "revoke" | "refresh") {
    run(async () => {
      setRemoving(undefined);
      try {
        const saved = await post<AIMCP & { revocation_confirmed?: boolean }>(
          `/${c.id}/oauth/${action}`,
          { expected_revision: c.revision },
        );
        if (!mounted.current) return;
        reconcile(items.map((item) => (item.id === c.id ? saved : item)));
        if (action === "revoke" && !saved.revocation_confirmed)
          setNotice("已断开本地连接。请前往服务商确认撤销。");
        else if (action === "revoke") setNotice("服务商已确认撤销请求。");
        else if (action === "refresh") setNotice("授权已续期");
      } catch (e) {
        await load().catch(() => {});
        throw e;
      }
    });
  }
  return (
    <div className="ai-manager-body ai-mcp-manager" aria-busy={op.busy}>
      <Feedback {...op} showProgress={op.settled || !!edit || !!approval} />
      {notice && (
        <p role="status" className="ai-mcp-notice">
          {tr(notice)}
        </p>
      )}
      {!edit && !approval && (
        <>
          <div className="ai-manager-row">
            <Button
              size="sm"
              variant="outline"
              disabled={op.busy}
              onClick={() => {
                setNotice("");
                setEdit({
                  id: "",
                  name: "",
                  scope: "personal",
                  auth_type: "oauth",
                  url: "",
                  revision: 0,
                  tools: [],
                  approved_tools: [],
                  verified_at: null,
                  editable: true,
                });
              }}
            >
              <Plus size={14} />
              {tr("新建连接")}
            </Button>
            <Button
              size="icon"
              variant="ghost"
              disabled={op.busy}
              aria-label={tr("刷新")}
              onClick={() => run(() => load())}
            >
              <RefreshCw size={14} />
            </Button>
          </div>
          <p className="muted">
            {tr("验证后选择只读工具，勾选连接即可在对话中使用。")}
          </p>
          {ai.mcpIDs.length >= 3 && (
            <p role="status" className="muted">
              {tr("最多选择三个 MCP 连接")}
            </p>
          )}
          {!items.length && !op.settled && !op.error && <ContentSkeleton />}
          {items.map((c) => {
            const status = mcpOAuthState(c, now);
            const active = status === "connected" || status === "expired";
            const editable = c.editable && (admin || c.scope === "personal");
            const selectable = canUseMCP(c, now);
            const atLimit = ai.mcpIDs.length >= 3 && !ai.mcpIDs.includes(c.id);
            const canVerify = !status || status === "connected";
            const canConnect = !!status && status !== "connected";
            return (
              <article className="ai-mcp-connection" key={c.id}>
                <label className="ai-check">
                  <input
                    type="checkbox"
                    disabled={!selectable || atLimit || ai.busy || op.busy}
                    checked={selectable && ai.mcpIDs.includes(c.id)}
                    onChange={(e) =>
                      ai.setMCPIDs(
                        e.target.checked
                          ? [...ai.mcpIDs, c.id]
                          : ai.mcpIDs.filter((id) => id !== c.id),
                      )
                    }
                  />
                  <span>
                    <strong>{c.name}</strong>
                    <small>{c.url}</small>
                  </span>
                </label>
                <div className="ai-mcp-meta">
                  <span>
                    {tr(c.scope === "personal" ? "个人" : "团队共用")}
                  </span>
                  {status && (
                    <span data-state={status}>
                      OAuth ·{" "}
                      {tr(
                        {
                          disconnected: "未连接",
                          expired: "已过期",
                          connected: "已连接",
                          revoked: "已在 CoFlow 撤销",
                        }[status],
                      )}
                    </span>
                  )}
                  {status === "connected" && c.oauth_expires_at && (
                    <span>
                      {tr("{date} 到期", {
                        date: date(c.oauth_expires_at, {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        }),
                      })}
                    </span>
                  )}
                  {active && c.oauth_refreshable && (
                    <span>{tr("使用时自动续期")}</span>
                  )}
                  {c.verified_at && (
                    <span>
                      {tr("已授权 {count} 个工具", {
                        count: c.approved_tools.length,
                      })}
                    </span>
                  )}
                  {canVerify && !c.verified_at && <span>{tr("待验证")}</span>}
                </div>
                {editable && (
                  <div className="ai-mcp-actions">
                    {canConnect && (
                      <Button
                        type="button"
                        size="sm"
                        variant={c.oauth_refreshable ? "outline" : "default"}
                        disabled={op.busy}
                        onClick={() => run(() => authorize(c))}
                      >
                        {tr(status === "expired" ? "重新授权" : "浏览器授权")}
                        <ArrowUpRight />
                      </Button>
                    )}
                    {canVerify && (
                      <Button
                        type="button"
                        size="sm"
                        variant={c.verified_at ? "outline" : "default"}
                        disabled={op.busy}
                        onClick={() =>
                          run(async () => {
                            const saved = await post<AIMCP>(
                              `/${c.id}/verify`,
                              {},
                            ).catch(async (e) => {
                              await load().catch(() => {});
                              throw e;
                            });
                            if (!mounted.current) return;
                            reconcile(
                              items.map((item) =>
                                item.id === c.id ? saved : item,
                              ),
                            );
                            setApproval(saved);
                            setNames(saved.approved_tools.map((t) => t.name));
                          })
                        }
                      >
                        {tr("验证与授权")}
                      </Button>
                    )}
                    {active ? (
                      <>
                        {c.oauth_refreshable && (
                          <Button
                            type="button"
                            size="sm"
                            variant={status === "expired" ? "default" : "ghost"}
                            disabled={op.busy}
                            onClick={() => manage(c, "refresh")}
                          >
                            {tr("续期")}
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={op.busy}
                          onClick={() =>
                            setRemoving({ item: c, action: "disconnect" })
                          }
                        >
                          {tr("断开")}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={op.busy}
                          onClick={() =>
                            setRemoving({ item: c, action: "revoke" })
                          }
                        >
                          {tr("撤销")}
                        </Button>
                      </>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={op.busy}
                        onClick={() => {
                          setNotice("");
                          setEdit({ ...c, token: "" });
                        }}
                      >
                        {tr("编辑")}
                      </Button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </>
      )}
      {removing && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setRemoving(undefined);
          }}
        >
          <DialogContent className="ai-confirm-dialog">
            <DialogTitle>
              {tr(
                removing.action === "revoke"
                  ? "撤销 OAuth 授权？"
                  : "断开 OAuth 连接？",
              )}
            </DialogTitle>
            <DialogDescription>
              {removing.item.name} ·{" "}
              {tr(removing.item.scope === "team" ? "团队共用" : "个人")}
              <br />
              {tr(
                removing.action === "disconnect"
                  ? "仅清除本地令牌和工具授权，不向服务商请求撤销。"
                  : removing.item.oauth_revocable
                    ? "请求服务商撤销授权，并清除本地令牌和工具授权。"
                    : "服务商未提供撤销地址。将清除本地令牌和工具授权，请前往服务商撤销。",
              )}
            </DialogDescription>
            <div className="ai-form-actions">
              <Button variant="outline" onClick={() => setRemoving(undefined)}>
                {tr("取消")}
              </Button>
              <Button onClick={() => manage(removing.item, removing.action)}>
                {tr(
                  removing.action === "revoke" && removing.item.oauth_revocable
                    ? "撤销"
                    : "断开",
                )}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
      {edit && (
        <MCPForm
          initial={edit}
          admin={admin}
          busy={op.busy}
          onCancel={() => setEdit(null)}
          onSave={(draft) =>
            run(async () => {
              const saved = await post<AIMCP>("", mcpDraft(draft));
              if (!mounted.current) return;
              reconcile([saved, ...items.filter((c) => c.id !== saved.id)]);
              setEdit(null);
              if (saved.auth_type === "oauth") await authorize(saved);
            })
          }
        />
      )}
      {approval && (
        <>
          <h3>{approval.name}</h3>
          {approval.tools.length === 0 && (
            <p>{tr("该服务未声明可用的只读工具。")}</p>
          )}
          {approval.tools.map((t) => (
            <label className="ai-check" key={t.name}>
              <input
                type="checkbox"
                disabled={op.busy}
                checked={names.includes(t.name)}
                onChange={(e) =>
                  setNames(
                    e.target.checked
                      ? [...names, t.name]
                      : names.filter((n) => n !== t.name),
                  )
                }
              />
              <span>
                <strong>{t.name}</strong>
                <small>{t.description}</small>
              </span>
            </label>
          ))}
          <div className="ai-manager-row">
            <Button
              size="sm"
              disabled={op.busy}
              onClick={() =>
                void op.run(async () => {
                  await post(`/${approval.id}/approve`, {
                    expected_revision: approval.revision,
                    tools: names,
                  });
                  setApproval(null);
                  await load();
                })
              }
            >
              {tr("确认授权")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={op.busy}
              onClick={() => setApproval(null)}
            >
              {tr("取消")}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
export function AssistantCalendarPlans() {
  const params = useSearchParams();
  const ai = useAssistant(),
    { t: tr, locale } = useI18n();
  const [jobs, setJobs] = useState<AIJob[]>([]);
  useEffect(() => {
    let alive = true;
    void request<{ items: AIJob[] }>("/assistant/jobs")
      .then(
        (v) =>
          alive &&
          setJobs(
            v.items.filter(
              (j) =>
                j.enabled &&
                ["project", "domain", "member"].every(
                  (k) =>
                    !params.get(k) ||
                    !j.context[k] ||
                    j.context[k] === params.get(k),
                ),
            ),
          ),
      )
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [
    ai.manager,
    params.get("project"),
    params.get("domain"),
    params.get("member"),
  ]);
  if (!jobs.length) return null;
  return (
    <div className="ai-calendar-plans">
      <span>{tr("定时计划")}</span>
      {jobs.slice(0, 3).map((j) => (
        <button key={j.id} type="button" onClick={() => ai.setManager("jobs")}>
          {j.title}
          {j.last_run_state && ` · ${tr(j.last_run_state)}`} ·{" "}
          {new Date(j.next_run_at).toLocaleString(locale, {
            month: "short",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            timeZone: j.timezone,
          })}
        </button>
      ))}
    </div>
  );
}
