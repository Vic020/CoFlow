"use client";
import { createPortal } from "react-dom";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import { LoadingStatus, PageLoading } from "./ui/loading-status";
import { publicDemo } from "@/lib/runtime";
import {
  Plus,
  Search,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Copy,
  Check,
  CalendarDays,
  CircleCheck,
  Flag,
  UserRound,
  Clock,
} from "lucide-react";
import { useSharedFilters } from "./shared-filters";
import { useI18n } from "./i18n-provider";
import { Button } from "./ui/button";
import { SelectMenu } from "./ui/select-menu";
import { ActionMenu } from "./ui/action-menu";
import { AgentAccess } from "./agent-access";
import { todoManagementPrompt } from "@/lib/report-prompt";
import { TodoAgentAccess, TodoAPIAccess } from "./todo-agent-access";
import { RememberContext } from "./context-workspace";
import { TodoCollaboration, DelegationManager } from "./todo-collaboration";
import { TodoReviewPanel, reviewLabels } from "./todo-review";
import { TodoSchedule } from "./todo-schedule";
import { taskDay, repeatDates, weekly, taskLabel } from "@/lib/task-dates";
import { validCivilDay, validSchedule } from "@/lib/calendar";
import { TodoDetailFields } from "./todo-detail-fields";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "./ui/dialog";
import { ReportCompose } from "./report-compose";
import { TodoFollow } from "./todo-follow";
import { NotificationCenter } from "./notification-center";
import { loadTodoPages } from "@/lib/todo-loader";
import { ApiError, Meta, Report, request, dateKey } from "@/lib/types";
import {
  defaultColumnName,
  emptyTodo,
  Todo,
  TodoBoardData,
  TodoColumn,
} from "@/lib/todo";
function ManualTaskPanel({
  detail,
  children,
}: {
  detail: boolean;
  children: ReactNode;
}) {
  return detail ? (
    <>{children}</>
  ) : (
    <TabsContent value="manual">{children}</TabsContent>
  );
}

function syncTodoLink(id: string | null) {
  const url = new URL(window.location.href);
  if (url.searchParams.get("todo") === id) return;
  if (id) url.searchParams.set("todo", id);
  else url.searchParams.delete("todo");
  url.searchParams.delete("comment");
  window.history.replaceState(null, "", url.pathname + url.search + url.hash);
}

export function TodoBoard({ meta }: { meta: Meta }) {
  const [headerTarget, setHeaderTarget] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setHeaderTarget(document.getElementById("todo-header-actions"));
  }, []);
  const { t: tr, locale, timeZone, date } = useI18n();
  const shared = useSharedFilters();
  const { project, domain, member: assignee } = shared.filters;
  const [delegating, setDelegating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [board, setBoard] = useState<TodoBoardData | null>(null),
    [tasks, setTasks] = useState<Todo[]>([]),
    [query, setQuery] = useState(""),
    [scope, setScope] = useState("all"),
    [archived, setArchived] = useState(false);
  const [selected, setSelected] = useState<Todo | null>(null),
    [draft, setDraft] = useState<Todo | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [tab, setTab] = useState("discussion"),
    [comment, setComment] = useState(""),
    [mentions, setMentions] = useState<string[]>([]),
    [reporting, setReporting] = useState(false),
    [column, setColumn] = useState<TodoColumn | null>(null),
    [target, setTarget] = useState(""),
    [drag, setDrag] = useState<{
      kind: string;
      id: string;
    } | null>(null),
    [notice, setNotice] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const lanes = useRef<HTMLDivElement>(null);
  const jumpTarget = useRef<HTMLElement | null>(null);
  const [dropColumn, setDropColumn] = useState("");
  const { byColumn, completed } = useMemo(() => {
    const byColumn = new Map<string, Todo[]>();
    let completed = 0;
    for (const task of tasks) {
      const column = byColumn.get(task.column_id);
      if (column) column.push(task);
      else byColumn.set(task.column_id, [task]);
      if (task.completed_at) completed++;
    }
    return { byColumn, completed };
  }, [tasks]);
  function endDrag() {
    setDropColumn("");
    setDrag(null);
  }
  const [creationTab, setCreationTab] = useState("manual");
  const [fieldEditing, setFieldEditing] = useState(false),
    [reviewEditing, setReviewEditing] = useState(false);
  const detailEditing = fieldEditing || reviewEditing;
  const [copiedTarget, setCopiedTarget] = useState<{
    target: string;
    time: number;
  } | null>(null);
  useEffect(() => {
    if (!copiedTarget) return;
    const timer = setTimeout(() => setCopiedTarget(null), 2500);
    return () => clearTimeout(timer);
  }, [copiedTarget]);
  const [reports, setReports] = useState<Report[]>([]);
  const detailRequest = useRef(0);
  const version = useRef(0),
    mounted = useRef(true),
    pending = useRef({
      hash: "",
      id: "",
    });
  const admin = meta.role === "admin" || meta.mode === "local-demo";
  const name = (id: string) =>
    meta.members.find((m) => m.id === id)?.name || tr("已离开成员");
  const columnName = (c: TodoColumn) =>
    defaultColumnName(c) ? tr(c.name) : c.name;
  const selectedColumn = board?.columns.find(
    (c) => c.id === selected?.column_id,
  );
  const columns = board?.columns.filter((c) => !c.archived) || [];
  const count = new Intl.NumberFormat(locale);
  const today = dateKey(new Date().toISOString(), timeZone);
  const canWrite = (t: Todo) =>
    admin ||
    t.creator_id === meta.current_user ||
    t.assignee_id === meta.current_user;
  const load = useCallback(async () => {
    const v = ++version.current;
    setLoading(true);
    try {
      const [b, all] = await Promise.all([
        request<TodoBoardData>("/todo-board"),
        loadTodoPages(request, {
          q: query,
          project,
          domain,
          assignee,
          scope,
          archived: String(archived),
        }),
      ]);
      if (v !== version.current || !mounted.current) return;
      setBoard(b);
      setTasks(all);
      setError("");
    } catch (e) {
      if (v === version.current && mounted.current)
        setError((e as Error).message);
    } finally {
      if (v === version.current && mounted.current) setLoading(false);
    }
  }, [query, project, domain, assignee, scope, archived]);
  useEffect(() => {
    const changed = () => void load();
    window.addEventListener("coflow:assistant-change", changed);
    return () => window.removeEventListener("coflow:assistant-change", changed);
  }, [load]);
  useEffect(() => {
    mounted.current = true;
    void load();
    const timer = setInterval(() => void load(), 30000);
    return () => {
      mounted.current = false;
      version.current++;
      clearInterval(timer);
    };
  }, [load]);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("todo");
    if (id) void open(id);
  }, []);
  async function open(id: string) {
    const current = ++detailRequest.current;
    setError("");
    try {
      const t = await request<Todo>(`/todos/${id}`);
      if (!mounted.current || current !== detailRequest.current) return;
      syncTodoLink(t.id);
      setSelected(t);
      setDraft(structuredClone(t));
      setCreationTab("manual");
      setTab("discussion");
      const rs = await request<{
        items: Report[];
      }>("/reports");
      if (mounted.current && current === detailRequest.current)
        setReports(rs.items);
    } catch (e) {
      if (mounted.current && current === detailRequest.current)
        setError((e as Error).message);
    }
  }
  function operation(payload: unknown) {
    const hash = JSON.stringify(payload);
    if (pending.current.hash !== hash)
      pending.current = {
        hash,
        id: crypto.randomUUID(),
      };
    return pending.current.id;
  }
  async function change(
    t: Todo,
    action: string,
    extra: Record<string, unknown> = {},
  ) {
    if (busy) return false;
    setBusy(true);
    setError("");
    const data = {
      ...extra,
      action,
      expected_revision: t.revision,
      board_revision: board?.revision,
    };
    try {
      const updated = await request<Todo>(`/todos/${t.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          ...data,
          operation_id: operation({
            id: t.id,
            ...data,
          }),
        }),
      });
      pending.current = {
        hash: "",
        id: "",
      };
      if (!mounted.current) return false;
      if (selected?.id === t.id) {
        setSelected(updated);
        setDraft(structuredClone(updated));
      }
      if (action === "comment") {
        setComment("");
        setMentions([]);
      }
      await load();
      if (action === "move") setNotice(tr("任务已移动"));
      return true;
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
      if (e instanceof ApiError && e.status === 409) await load();
      return false;
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft || busy) return;
    if (
      !validSchedule(draft.schedule) ||
      (draft.repeat && !repeatDates(draft.schedule, draft.repeat).length)
    ) {
      setError(tr("请检查排期与重复规则"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const data = {
        title: draft.title,
        body: draft.body,
        column_id: draft.column_id,
        assignee_id: draft.assignee_id,
        project_id: draft.project_id,
        domains: draft.domains,
        priority: draft.priority,
        due_date: draft.due_date,
        schedule: draft.schedule,
        repeat: draft.repeat,
        links: draft.links,
        source_id: draft.source_id,
        action: "edit",
        expected_revision: draft.revision,
      };
      const t = await request<Todo>(
        draft.id ? `/todos/${draft.id}` : "/todos",
        {
          method: draft.id ? "PATCH" : "POST",
          body: JSON.stringify({
            ...data,
            operation_id: operation(data),
          }),
        },
      );
      pending.current = {
        hash: "",
        id: "",
      };
      if (!mounted.current) return;
      if (!draft.id) {
        setSelected(null);
        setDraft(null);
      } else {
        setSelected(t);
        setDraft(structuredClone(t));
      }
      await load();
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
      if (e instanceof ApiError && e.status === 409) await load();
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  async function changeColumn(id: string, data: Record<string, unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const body = {
        ...data,
        board_revision: board?.revision,
      };
      await request(id ? `/todo-columns/${id}` : "/todo-columns", {
        method: id ? "PATCH" : "POST",
        body: JSON.stringify({
          ...body,
          operation_id: operation({
            id,
            ...body,
          }),
        }),
      });
      pending.current = {
        hash: "",
        id: "",
      };
      if (!mounted.current) return;
      setColumn(null);
      await load();
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
      if (e instanceof ApiError && e.status === 409) await load();
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  const opened = useRef(false);
  useEffect(() => {
    if (!board || opened.current || publicDemo) return;
    const params = new URLSearchParams(window.location.search);
    const day = params.get("repeat") || "";
    if (!validCivilDay(day) || params.has("todo")) return;
    const col = board.columns.find((c) => !c.archived && !c.done);
    if (!col) return;
    opened.current = true;
    create(col.id, day);
    params.delete("repeat");
    window.history.replaceState(
      window.history.state,
      "",
      window.location.pathname + "?" + params,
    );
  }, [board]);
  function create(col: string, day?: string) {
    detailRequest.current++;
    syncTodoLink(null);
    const t = {
      ...emptyTodo(col),
      ...(day
        ? {
            schedule: {
              kind: "date-range" as const,
              start_date: day,
              end_date: day,
            },
            repeat: weekly(day),
          }
        : {}),
      source_id: crypto.randomUUID(),
      project_id: project,
      domains: domain ? [domain] : [],
    };
    setCreationTab("manual");
    setDraft(t);
    setSelected(null);
    setError("");
    setTab("discussion");
  }
  function orderColumn(id: string, delta: number) {
    if (!board) return;
    const ids = board.columns.map((c) => c.id),
      i = ids.indexOf(id),
      j = i + delta;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    void changeColumn(id, {
      action: "order",
      ids,
    });
  }
  const set = (key: keyof Todo, value: unknown) =>
    setDraft((d) =>
      d
        ? {
            ...d,
            [key]: value,
          }
        : d,
    );
  async function copyTodoPrompt() {
    setError("");
    setCopiedTarget(null);
    try {
      const prompt = todoManagementPrompt({
        origin: window.location.origin,
        target: { team: meta.team.id, member: meta.current_user },
        locale,
        mode: publicDemo
          ? "offline-demo"
          : meta.mode === "local-demo"
            ? "local-demo"
            : "team",
      });
      await navigator.clipboard.writeText(prompt);
      if (mounted.current)
        setCopiedTarget({ target: "management", time: Date.now() });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const priorities: Record<string, string> = {
    none: "无优先级",
    low: "低",
    medium: "中",
    high: "高",
  };
  const actions: Record<string, string> = {
    created: "创建任务",
    edit: "编辑任务",
    move: "移动任务",
    complete: "完成任务",
    reopen: "重新打开",
    archive: "归档",
    restore: "恢复",
    comment: "发表评论",
    "submit-review": "提交验收",
    "withdraw-review": "撤回验收",
    "approve-review": "已通过验收",
    "request-changes": "退回修改",
    "report-link": "关联简报",
    "report-move": "上报并移动",
    "collaboration-transfer": "协作转交",
    "column-migration": "列归档迁移",
    "column-completion": "列完成属性变更",
    classification: "整理分类",
    "delete-comment": "删除评论",
    "restore-comment": "恢复评论",
  };
  return (
    <section className="todo-workspace" aria-busy={loading}>
      {headerTarget &&
        createPortal(
          <div className="todo-toolbar">
            <label className="search">
              <Search size={16} />
              <input
                aria-label={tr("搜索任务")}
                placeholder={tr("搜索任务")}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <div className="todo-actions">
              <Button variant="ghost" onClick={() => setDelegating(true)}>
                {tr("持续委托")}
              </Button>
              <LoadingStatus active={loading && !!board} />
              {meta.mode !== "local-demo" && (
                <NotificationCenter team={meta.team.id} />
              )}
              <Button
                variant="outline"
                className="todo-agent-quick"
                title={tr("Agent 一键管理")}
                onClick={() => void copyTodoPrompt()}
              >
                {copiedTarget?.target === "management" ? (
                  <Check size={15} />
                ) : (
                  <Copy size={15} />
                )}
                <span aria-live="polite">
                  {tr(
                    copiedTarget?.target === "management"
                      ? "已复制"
                      : "Agent 一键管理",
                  )}
                </span>
              </Button>
              <Button
                onClick={() =>
                  create(
                    board?.columns.find((c) => !c.archived && !c.done)?.id ||
                      "",
                  )
                }
                disabled={!board}
              >
                <Plus size={16} />
                {tr("新建任务")}
              </Button>
            </div>
          </div>,
          headerTarget,
        )}
      <div className="todo-filters">
        <div className="todo-scopes">
          {[
            ["all", "全部"],
            ["related", "与我相关"],
            ["todo", "待我处理"],
          ].map(([value, label]) => (
            <button
              key={value}
              aria-pressed={scope === value}
              className={scope === value ? "active" : ""}
              onClick={() => setScope(value)}
            >
              {tr(label)}
            </button>
          ))}
        </div>
        <button
          aria-pressed={archived}
          className={archived ? "active" : ""}
          onClick={() => setArchived(!archived)}
        >
          {tr("已归档")}
        </button>
        <button
          onClick={() => {
            setQuery("");
            setScope("all");
            setArchived(false);
          }}
        >
          {tr("重置本页")}
        </button>
        {admin && (
          <ActionMenu label={tr("更多操作")}>
            {admin && (
              <>
                <button
                  onClick={() => {
                    setColumn({
                      id: "",
                      name: "",
                      done: false,
                      archived: false,
                      revision: 0,
                    });
                    setTarget("");
                  }}
                >
                  {tr("新增列")}
                </button>
                {board?.columns
                  .filter((c) => c.archived)
                  .map((c) => (
                    <button
                      key={c.id}
                      onClick={() =>
                        void changeColumn(c.id, {
                          action: "restore",
                          expected_revision: c.revision,
                        })
                      }
                    >
                      {tr("恢复")} · {columnName(c)}
                    </button>
                  ))}
              </>
            )}
          </ActionMenu>
        )}
        <div className="todo-overview">
          <span className="todo-progress" title={tr("任务完成")}>
            <CircleCheck size={15} aria-hidden />
            <span>
              {board ? count.format(completed) : "–"} /{" "}
              {board ? count.format(tasks.length) : "–"}
            </span>
            <progress
              aria-label={tr("任务完成")}
              max={tasks.length || 1}
              value={completed}
            />
          </span>
          <SelectMenu
            variant="field"
            label={tr("跳转到列")}
            disabled={!columns.length}
            value=""
            onChange={(id) => {
              const pane = lanes.current;
              const lane = pane?.children[columns.findIndex((c) => c.id === id)];
              if (!pane || !(lane instanceof HTMLElement)) return;
              jumpTarget.current = lane;
              pane.scrollLeft +=
                lane.getBoundingClientRect().left - pane.getBoundingClientRect().left;
            }}
            onCloseAutoFocus={(event) => {
              const lane = jumpTarget.current;
              jumpTarget.current = null;
              if (!lane?.isConnected) return;
              event.preventDefault();
              lane.focus({ preventScroll: true });
            }}
            options={columns.map((c) => ({
              value: c.id,
              label: columnName(c) + " · " + count.format(byColumn.get(c.id)?.length || 0),
            }))}
          />
        </div>
      </div>
      {error && (
        <p className="error-text" role="alert">
          {tr(error)}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {!board ? (
        <PageLoading active={loading} variant="board" />
      ) : (
        <div className="todo-lanes" ref={lanes} onDragEnd={endDrag}>
          {columns.map((c) => {
            const cards = byColumn.get(c.id) || [];
            const series = new Map<string, Todo[]>();
            for (const task of cards) {
              if (!task.recurrence) continue;
              const id = task.recurrence.series_id;
              if (!series.has(id)) series.set(id, []);
              series.get(id)!.push(task);
            }
            const visible = cards.filter(
              (t) =>
                !t.recurrence ||
                expanded[t.recurrence.series_id] ||
                series.get(t.recurrence.series_id)?.[0] === t,
            );
            return (
              <section
                key={c.id}
                className="todo-lane"
                tabIndex={-1}
                aria-label={columnName(c)}
                data-done={c.done}
                data-target={dropColumn === c.id}
                onDragOver={(e) => {
                  if (!drag || busy) return;
                  e.preventDefault();
                  if (dropColumn !== c.id) setDropColumn(c.id);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null))
                    setDropColumn("");
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  endDrag();
                  if (busy) return;
                  if (drag?.kind === "task") {
                    const t = tasks.find((t) => t.id === drag.id);
                    if (t)
                      void change(t, "move", {
                        column_id: c.id,
                      });
                  } else if (
                    drag?.kind === "column" &&
                    admin &&
                    drag.id !== c.id
                  ) {
                    const ids = board.columns
                      .map((c) => c.id)
                      .filter((id) => id !== drag.id);
                    ids.splice(ids.indexOf(c.id), 0, drag.id);
                    void changeColumn(c.id, {
                      action: "order",
                      ids,
                    });
                  }
                }}
              >
                <header className="todo-lane-header">
                  <h2
                    draggable={admin && !busy}
                    onDragStart={() =>
                      setDrag({
                        kind: "column",
                        id: c.id,
                      })
                    }
                  >
                    {c.done ? (
                      <CircleCheck size={16} aria-hidden />
                    ) : (
                      admin && <GripVertical size={14} aria-hidden />
                    )}
                    <span title={columnName(c)}>{columnName(c)}</span>
                    <small>{count.format(cards.length)}</small>
                  </h2>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={tr("新建任务")}
                    onClick={() => create(c.id)}
                  >
                    <Plus size={15} />
                  </Button>
                  {admin && (
                    <ActionMenu label={tr("管理列")}>
                      <button
                        onClick={() => {
                          setColumn({
                            ...c,
                          });
                          setTarget("");
                        }}
                      >
                        {tr("管理列")}
                      </button>
                      <button onClick={() => orderColumn(c.id, -1)}>
                        {tr("向左移动")}
                      </button>
                      <button onClick={() => orderColumn(c.id, 1)}>
                        {tr("向右移动")}
                      </button>
                      {c.done && (
                        <button
                          onClick={() =>
                            void changeColumn(c.id, {
                              action: "default",
                            })
                          }
                        >
                          {tr("设为默认完成列")}
                        </button>
                      )}
                    </ActionMenu>
                  )}
                </header>
                <div className="todo-cards">
                  {visible.map((t) => {
                    const planned = taskDay(t.schedule, timeZone);
                    const owner = t.assignee_id ? name(t.assignee_id) : "";
                    return (
                      <article
                        key={t.id}
                        className={`todo-card priority-${t.priority}`}
                        data-dragging={
                          drag?.kind === "task" && t.id === drag.id
                        }
                        tabIndex={canWrite(t) ? 0 : undefined}
                        aria-label={taskLabel(t, timeZone)}
                        aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"
                        title={tr("聚焦卡片后，Alt 加左右方向键移动列")}
                        onKeyDown={(e) => {
                          if (
                            e.target !== e.currentTarget ||
                            !e.altKey ||
                            busy ||
                            !canWrite(t)
                          )
                            return;
                          const delta =
                            e.key === "ArrowRight"
                              ? 1
                              : e.key === "ArrowLeft"
                                ? -1
                                : 0;
                          if (!delta) return;
                          e.preventDefault();
                          const cols = board.columns.filter((c) => !c.archived),
                            dest =
                              cols[
                                cols.findIndex((c) => c.id === t.column_id) +
                                  delta
                              ];
                          if (dest)
                            void change(t, "move", { column_id: dest.id });
                        }}
                        draggable={canWrite(t) && !busy}
                        onDragStart={(e) => {
                          e.stopPropagation();
                          setDrag({
                            kind: "task",
                            id: t.id,
                          });
                        }}
                        onDrop={(e) => {
                          if (drag?.kind !== "task") return;
                          e.preventDefault();
                          e.stopPropagation();
                          endDrag();
                          if (busy) return;
                          const moved = tasks.find((x) => x.id === drag.id);
                          if (moved && moved.id !== t.id)
                            void change(moved, "move", {
                              column_id: c.id,
                              before_id: t.id,
                            });
                        }}
                      >
                        <button
                          className="todo-card-open"
                          onClick={() => void open(t.id)}
                        >
                          <strong>{t.title}</strong>
                          {t.recurrence && (
                            <small className="repeat-chip">
                              ↻ #{t.recurrence.index}
                              {!planned && " · " + tr("待排期")}
                            </small>
                          )}
                          <span className="todo-card-meta">
                            <span className="todo-owner">
                              <span aria-hidden>
                                {owner ? (
                                  Array.from(owner)[0]
                                ) : (
                                  <UserRound size={12} />
                                )}
                              </span>
                              <span>{owner || tr("未分配")}</span>
                            </span>
                            {t.priority !== "none" && (
                              <span
                                className="todo-priority"
                                title={tr("优先级")}
                              >
                                <Flag size={12} aria-hidden />{" "}
                                {tr(priorities[t.priority])}
                              </span>
                            )}
                          </span>
                          {t.blocked && (
                            <small className="context-warning">
                              {tr("等待解除阻塞")}
                            </small>
                          )}
                          {t.review && (
                            <small className="todo-review-badge">
                              {tr(reviewLabels[t.review.state] || "待提交验收")}
                            </small>
                          )}
                          <span className="todo-card-tags">
                            {t.project_id && (
                              <span>
                                {meta.projects.find(
                                  (p) => p.id === t.project_id,
                                )?.name || t.project_id}
                              </span>
                            )}
                            {t.domains.map((d) => (
                              <span key={d}>{d}</span>
                            ))}
                          </span>
                        </button>
                        {(planned || t.due_date) && (
                          <div className="todo-dates">
                            {planned && (
                              <Link
                                prefetch={false}
                                draggable={false}
                                title={tr("在日历中查看") + " · " + planned}
                                href={shared.href(
                                  "/calendar?mode=schedule&date=" + planned,
                                )}
                              >
                                <CalendarDays size={13} aria-hidden />
                                <span className="sr-only">{tr("排期")} </span>
                                <time dateTime={planned}>
                                  {date(planned + "T12:00:00Z", {
                                    timeZone: "UTC",
                                    month: "short",
                                    day: "numeric",
                                  })}
                                </time>
                              </Link>
                            )}
                            {t.due_date && (
                              <time
                                dateTime={t.due_date}
                                className={
                                  !t.completed_at &&
                                  !t.archived &&
                                  t.due_date < today
                                    ? "todo-overdue"
                                    : ""
                                }
                                title={tr("截止日期") + " · " + t.due_date}
                              >
                                <Clock size={13} aria-hidden />
                                {tr("截止日期")}{" "}
                                {date(t.due_date + "T12:00:00Z", {
                                  timeZone: "UTC",
                                  month: "short",
                                  day: "numeric",
                                })}
                              </time>
                            )}
                          </div>
                        )}
                        {canWrite(t) && (
                          <div className="todo-card-moves">
                            <SelectMenu
                              variant="field"
                              label={tr("移动任务")}
                              value={t.column_id}
                              disabled={busy}
                              onChange={(column_id) => void change(t, "move", { column_id })}
                              options={board.columns
                                .filter((c) => !c.archived)
                                .map((c) => ({ value: c.id, label: columnName(c) }))}
                            />
                            <button
                              aria-label={tr("置顶")}
                              disabled={busy || cards[0].id === t.id}
                              onClick={() =>
                                void change(t, "move", {
                                  column_id: c.id,
                                  before_id: cards[0].id,
                                })
                              }
                            >
                              <ArrowUp size={13} />
                            </button>
                            <button
                              aria-label={tr("置底")}
                              disabled={busy || cards.at(-1)?.id === t.id}
                              onClick={() =>
                                void change(t, "move", {
                                  column_id: c.id,
                                  after_id: cards.at(-1)?.id,
                                })
                              }
                            >
                              <ArrowDown size={13} />
                            </button>
                          </div>
                        )}
                        {t.recurrence &&
                          series.get(t.recurrence.series_id)![0] === t &&
                          series.get(t.recurrence.series_id)!.length > 1 && (
                            <button
                              className="repeat-toggle"
                              aria-expanded={!!expanded[t.recurrence.series_id]}
                              onClick={() => {
                                const id = t.recurrence!.series_id;
                                setExpanded((x) => ({ ...x, [id]: !x[id] }));
                              }}
                            >
                              {expanded[t.recurrence.series_id]
                                ? tr("收起期次")
                                : tr("展开本列 {n} 期", {
                                    n: series.get(t.recurrence.series_id)!
                                      .length,
                                  })}
                            </button>
                          )}
                      </article>
                    );
                  })}
                  {!cards.length && (
                    <button className="todo-empty" onClick={() => create(c.id)}>
                      <Plus size={14} aria-hidden />
                      {tr("添加任务")}
                    </button>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
      <Dialog
        open={!!draft}
        onOpenChange={(open) => {
          if (!open) {
            detailRequest.current++;
            syncTodoLink(null);
            setDraft(null);
            setSelected(null);
            setError("");
            setFieldEditing(false);
            setReviewEditing(false);
          }
        }}
      >
        <DialogContent
          className={`info-dialog report-hub-dialog ${draft?.id ? "todo-detail-dialog" : "todo-create-dialog"}`}
          onOpenAutoFocus={(event) => {
            const query = new URLSearchParams(window.location.search);
            if (
              selected &&
              query.get("todo") === selected.id &&
              query.get("comment")
            ) {
              const comment = document.getElementById(
                "todo-comment-" + query.get("comment"),
              );
              if (comment) {
                event.preventDefault();
                comment.focus();
              }
            }
          }}
          onEscapeKeyDown={(event) => {
            if (detailEditing) event.preventDefault();
          }}
        >
          <DialogTitle className="modal-title">
            {tr(draft?.id ? "任务详情" : "新建任务")}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {tr("共同分工、推进与验收交付")}
          </DialogDescription>
          {draft && (
            <Tabs
              value={creationTab}
              onValueChange={setCreationTab}
              className={draft.id ? "" : "report-hub-tabs"}
            >
              {!draft.id && (
                <TabsList aria-label={tr("任务创建方式")}>
                  {[
                    ["manual", "手动创建"],
                    ["agent", "Agent"],
                    ["skill", "Skill"],
                    ["api", "API"],
                    ["cli", "CLI"],
                  ].map(([value, label]) => (
                    <TabsTrigger key={value} value={value}>
                      {tr(label)}
                    </TabsTrigger>
                  ))}
                </TabsList>
              )}
              <ManualTaskPanel detail={!!draft.id}>
                {selected && (
                  <>
                    <div className="todo-detail-status">
                      <span data-done={selectedColumn?.done}>
                        {selectedColumn?.done && (
                          <Check size={14} aria-hidden="true" />
                        )}
                        {selectedColumn ? columnName(selectedColumn) : "—"}
                      </span>
                      {selected.archived && <span>{tr("已归档")}</span>}
                      {meta.mode !== "local-demo" && (
                        <TodoFollow key={selected.id} id={selected.id} />
                      )}
                    </div>
                    <TodoDetailFields
                      task={selected}
                      family={
                        selected.recurrence
                          ? tasks.filter(
                              (t) =>
                                t.recurrence?.series_id ===
                                selected.recurrence?.series_id,
                            )
                          : []
                      }
                      onOpen={open}
                      meta={meta}
                      writable={
                        canWrite(selected) &&
                        selected.review?.state !== "approved"
                      }
                      busy={busy || reviewEditing}
                      onSave={(patch) => change(selected, "edit", patch)}
                      onEditingChange={setFieldEditing}
                    />
                    <RememberContext
                      meta={meta}
                      kind="todo"
                      id={selected.id}
                      title={selected.title}
                      body={selected.body}
                      project={selected.project_id}
                      domains={selected.domains}
                      revision={String(selected.revision)}
                    />
                    <TodoCollaboration
                      task={selected}
                      tasks={tasks}
                      meta={meta}
                      writable={canWrite(selected)}
                      busy={busy}
                      onSave={(patch) => change(selected, "edit", patch)}
                      onAction={(action, extra) =>
                        change(selected, action, extra)
                      }
                      columns={board?.columns || []}
                    />
                    {(meta.agent_capabilities?.includes("todo-review-v1") ||
                      selected.review) && (
                      <TodoReviewPanel
                        task={selected}
                        meta={meta}
                        writable={canWrite(selected)}
                        busy={busy || fieldEditing}
                        onAction={(action, extra) =>
                          change(selected, action, extra)
                        }
                        onSave={(patch) => change(selected, "edit", patch)}
                        onEditingChange={setReviewEditing}
                      />
                    )}
                  </>
                )}
                {!draft.id && (
                  <form className="workspace-form" onSubmit={save}>
                    <label>
                      {tr("标题")}
                      <input
                        autoFocus
                        required
                        maxLength={500}
                        value={draft.title}
                        disabled={!!draft.id && !canWrite(draft)}
                        onChange={(e) => set("title", e.target.value)}
                      />
                    </label>
                    <div className="form-grid">
                      <label>
                        {tr("负责人")}
                        <SelectMenu
                          variant="field"
                          label={tr("负责人")}
                          value={draft.assignee_id}
                          onChange={(id) => set("assignee_id", id)}
                          options={[
                            { value: "", label: tr("未分配") },
                            ...(draft.assignee_id && !meta.members.some((m) => m.id === draft.assignee_id)
                              ? [{ value: draft.assignee_id, label: tr("已离开成员") }]
                              : []),
                            ...meta.members.map((m) => ({ value: m.id, label: m.name })),
                          ]}
                        />
                      </label>
                      <label>
                        {tr("优先级")}
                        <SelectMenu
                          variant="field"
                          label={tr("优先级")}
                          value={draft.priority}
                          onChange={(priority) => set("priority", priority)}
                          options={Object.entries(priorities).map(([value, label]) => ({
                            value, label: tr(label),
                          }))}
                        />
                      </label>
                      <label>
                        {tr("项目")}
                        <SelectMenu
                          variant="field"
                          label={tr("项目")}
                          value={draft.project_id}
                          onChange={(id) => set("project_id", id)}
                          options={[
                            { value: "", label: tr("未归属") },
                            ...meta.projects
                              .filter((p) => p.status !== "archived" || p.id === draft.project_id)
                              .map((p) => ({ value: p.id, label: p.name })),
                          ]}
                        />
                      </label>
                      <label>
                        {tr("截止日期")}
                        <input
                          type="date"
                          value={draft.due_date}
                          onChange={(e) => set("due_date", e.target.value)}
                        />
                      </label>
                    </div>
                    {!publicDemo && (
                      <fieldset className="todo-date-box">
                        <legend>{tr("排期")}</legend>
                        <TodoSchedule
                          value={draft}
                          onChange={(schedule, repeat) =>
                            setDraft({ ...draft, schedule, repeat })
                          }
                        />
                      </fieldset>
                    )}
                    <fieldset>
                      <legend>{tr("领域")}</legend>
                      <div className="todo-domains">
                        {meta.domains.map((d) => (
                          <label key={d}>
                            <input
                              type="checkbox"
                              checked={draft.domains.includes(d)}
                              onChange={(e) =>
                                set(
                                  "domains",
                                  e.target.checked
                                    ? [...draft.domains, d]
                                    : draft.domains.filter((x) => x !== d),
                                )
                              }
                            />
                            {d}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                    {!draft.id && (
                      <label>
                        {tr("所属列")}
                        <SelectMenu
                          variant="field"
                          label={tr("所属列")}
                          value={draft.column_id}
                          onChange={(id) => set("column_id", id)}
                          options={(board?.columns ?? [])
                            .filter((c) => !c.archived)
                            .map((c) => ({ value: c.id, label: columnName(c) }))}
                        />
                      </label>
                    )}
                    <label>
                      {tr("描述")}
                      <textarea
                        rows={5}
                        maxLength={50000}
                        value={draft.body}
                        onChange={(e) => set("body", e.target.value)}
                      />
                    </label>
                    <fieldset>
                      <legend>{tr("交付链接")}</legend>
                      {draft.links.map((l, i) => (
                        <div className="todo-link-edit" key={i}>
                          <input
                            aria-label={tr("链接名称")}
                            placeholder={tr("链接名称")}
                            value={l.title}
                            onChange={(e) =>
                              set(
                                "links",
                                draft.links.map((x, j) =>
                                  i === j
                                    ? {
                                        ...x,
                                        title: e.target.value,
                                      }
                                    : x,
                                ),
                              )
                            }
                          />
                          <input
                            type="url"
                            required
                            aria-label={tr("链接地址")}
                            placeholder="https://"
                            value={l.url}
                            onChange={(e) =>
                              set(
                                "links",
                                draft.links.map((x, j) =>
                                  i === j
                                    ? {
                                        ...x,
                                        url: e.target.value,
                                      }
                                    : x,
                                ),
                              )
                            }
                          />
                          <button
                            type="button"
                            onClick={() =>
                              set(
                                "links",
                                draft.links.filter((_, j) => i !== j),
                              )
                            }
                          >
                            {tr("移除")}
                          </button>
                        </div>
                      ))}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={draft.links.length >= 20}
                        onClick={() =>
                          set("links", [
                            ...draft.links,
                            {
                              title: "",
                              url: "",
                            },
                          ])
                        }
                      >
                        {tr("添加链接")}
                      </Button>
                    </fieldset>
                    {(!draft.id || canWrite(draft)) && (
                      <Button disabled={busy}>{tr("保存")}</Button>
                    )}
                  </form>
                )}
                {selected && (
                  <>
                    <div className="todo-detail-actions">
                      {canWrite(selected) && (
                        <>
                          {(!selected.review || selected.completed_at) && (
                            <Button
                              variant="outline"
                              disabled={busy || detailEditing}
                              onClick={() =>
                                void change(
                                  selected,
                                  selected.completed_at ? "reopen" : "complete",
                                )
                              }
                            >
                              {tr(
                                selected.completed_at ? "重新打开" : "完成任务",
                              )}
                            </Button>
                          )}
                          <Button
                            variant="outline"
                            disabled={busy || detailEditing}
                            onClick={() =>
                              void change(
                                selected,
                                selected.archived ? "restore" : "archive",
                              )
                            }
                          >
                            {tr(selected.archived ? "恢复" : "归档")}
                          </Button>
                        </>
                      )}
                      <Button
                        variant="outline"
                        disabled={detailEditing}
                        onClick={() => setReporting(true)}
                      >
                        {tr("上报进展")}
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(
                              `${window.location.origin}${window.location.pathname}?todo=${selected.id}`,
                            );
                            setCopiedTarget({
                              target: "link",
                              time: Date.now(),
                            });
                          } catch (e) {
                            setError((e as Error).message);
                          }
                        }}
                      >
                        {tr(
                          copiedTarget?.target === "link"
                            ? "已复制"
                            : "复制链接",
                        )}
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() => void open(selected.id)}
                      >
                        {tr("重新读取")}
                      </Button>
                    </div>
                    <section className="todo-reports">
                      <h3>{tr("关联简报")}</h3>
                      {selected.report_ids.map((id) => (
                        <Link
                          key={id}
                          href={`/?report=${encodeURIComponent(id)}`}
                        >
                          {reports.find((r) => r.id === id)?.title ||
                            tr("查看简报")}
                        </Link>
                      ))}
                      {!!selected.unavailable_reports && (
                        <p className="muted">
                          {tr("{count} 条关联简报不可用", {
                            count: selected.unavailable_reports,
                          })}
                        </p>
                      )}
                      {!selected.report_ids.length &&
                        !selected.unavailable_reports && (
                          <p className="muted">{tr("暂无关联简报")}</p>
                        )}
                    </section>
                    <div className="todo-scopes" role="tablist">
                      {[
                        ["discussion", "讨论"],
                        ["history", "历史"],
                      ].map(([id, label]) => (
                        <button
                          role="tab"
                          aria-selected={tab === id}
                          key={id}
                          className={tab === id ? "active" : ""}
                          onClick={() => setTab(id)}
                        >
                          {tr(label)}
                        </button>
                      ))}
                    </div>
                    {tab === "discussion" ? (
                      <section>
                        {(selected.comments ?? []).map((c) => (
                          <article
                            className="todo-comment"
                            id={`todo-comment-${c.id}`}
                            tabIndex={-1}
                            key={c.id}
                          >
                            <small>
                              {name(c.author_id)} ·{" "}
                              {date(c.created_at, {
                                dateStyle: "medium",
                                timeStyle: "short",
                              })}
                            </small>
                            <p>{c.deleted ? tr("评论已删除") : c.body}</p>
                            {(c.author_id === meta.current_user || admin) && (
                              <button
                                disabled={busy || detailEditing}
                                onClick={() =>
                                  void change(
                                    selected,
                                    c.deleted
                                      ? "restore-comment"
                                      : "delete-comment",
                                    {
                                      comment_id: c.id,
                                    },
                                  )
                                }
                              >
                                {tr(c.deleted ? "恢复" : "删除")}
                              </button>
                            )}
                          </article>
                        ))}
                        <form
                          className="workspace-form"
                          onSubmit={(e) => {
                            e.preventDefault();
                            void change(selected, "comment", {
                              body: comment,
                              mentions,
                            });
                          }}
                        >
                          <textarea
                            required
                            rows={3}
                            maxLength={10000}
                            aria-label={tr("评论")}
                            value={comment}
                            onChange={(e) => setComment(e.target.value)}
                          />
                          <div className="todo-domains">
                            {meta.members
                              .filter((m) => m.id !== meta.current_user)
                              .map((m) => (
                                <label key={m.id}>
                                  <input
                                    type="checkbox"
                                    checked={mentions.includes(m.id)}
                                    onChange={(e) =>
                                      setMentions(
                                        e.target.checked
                                          ? [...mentions, m.id]
                                          : mentions.filter(
                                              (id) => id !== m.id,
                                            ),
                                      )
                                    }
                                  />
                                  @{m.name}
                                </label>
                              ))}
                          </div>
                          <Button
                            disabled={busy || detailEditing || !comment.trim()}
                          >
                            {tr("发表评论")}
                          </Button>
                        </form>
                      </section>
                    ) : (
                      <section>
                        {[...selected.history].reverse().map((h) => (
                          <details className="todo-history" key={h.id}>
                            <summary>
                              {tr(actions[h.action] || h.action)} ·{" "}
                              {name(h.actor_id)} ·{" "}
                              {date(h.created_at, {
                                dateStyle: "medium",
                                timeStyle: "short",
                              })}
                            </summary>
                            <p>
                              {h.agent} {h.model}
                            </p>
                            <div className="history-snapshots">
                              {(
                                [
                                  ["更新前", h.before],
                                  ["更新后", h.after],
                                ] as [string, Partial<Todo>][]
                              ).map(([label, v]) => (
                                <div key={label}>
                                  <small>{tr(label)}</small>
                                  <strong>{v.title || "—"}</strong>
                                  <p>{v.body}</p>
                                  {v.review && (
                                    <div className="todo-review-history">
                                      <small>
                                        {tr("任务验收")} ·{" "}
                                        {tr(
                                          reviewLabels[v.review.state] ||
                                            "待提交验收",
                                        )}{" "}
                                        · {name(v.review.reviewer_id)}
                                      </small>
                                      <p className="todo-review-criteria">
                                        {v.review.criteria}
                                      </p>
                                      {v.review.evidence && (
                                        <p className="todo-review-criteria">
                                          {tr("交付依据")} · {v.review.evidence}
                                        </p>
                                      )}
                                      {v.review.decision_note && (
                                        <p className="todo-review-criteria">
                                          {tr("验收意见")} ·{" "}
                                          {v.review.decision_note}
                                        </p>
                                      )}
                                    </div>
                                  )}

                                  <p>
                                    {board?.columns.find(
                                      (c) => c.id === v.column_id,
                                    )?.name || "—"}{" "}
                                    ·{" "}
                                    {v.assignee_id
                                      ? name(v.assignee_id)
                                      : tr("未分配")}
                                  </p>
                                  <p>
                                    {meta.projects.find(
                                      (p) => p.id === v.project_id,
                                    )?.name || tr("未归属")}{" "}
                                    · {v.domains?.join(" / ")}
                                  </p>
                                  <p>
                                    {v.due_date} ·{" "}
                                    {tr(priorities[v.priority || "none"])}
                                  </p>
                                </div>
                              ))}
                            </div>
                          </details>
                        ))}
                      </section>
                    )}
                  </>
                )}
              </ManualTaskPanel>
              {!draft.id && (
                <>
                  <TabsContent value="agent">
                    <TodoAgentAccess meta={meta} task={draft} />
                  </TabsContent>
                  <TabsContent value="skill">
                    {creationTab === "skill" && (
                      <AgentAccess
                        method="skill"
                        meta={meta}
                        onSelect={() => {}}
                        onClose={() => setDraft(null)}
                      />
                    )}
                  </TabsContent>
                  <TabsContent value="cli">
                    {creationTab === "cli" && (
                      <AgentAccess
                        method="cli"
                        cliAction="todo"
                        meta={meta}
                        onSelect={() => {}}
                        onClose={() => setDraft(null)}
                      />
                    )}
                  </TabsContent>
                  <TabsContent value="api">
                    <TodoAPIAccess meta={meta} task={draft} />
                  </TabsContent>
                </>
              )}
              {error && (
                <p className="error-text" role="alert">
                  {tr(error)}
                </p>
              )}
            </Tabs>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!column}
        onOpenChange={(open) => {
          if (!open) setColumn(null);
        }}
      >
        <DialogContent className="info-dialog column-dialog">
          <DialogTitle className="modal-title">
            {tr(column?.id ? "管理列" : "新增列")}
          </DialogTitle>
          <DialogDescription className="modal-description">
            {column?.id
              ? tr("{count} 项任务", { count: column.task_count || 0 })
              : tr("用列划分任务的推进阶段。")}
          </DialogDescription>
          {column && (
            <form
              className="workspace-form"
              onSubmit={(e) => {
                e.preventDefault();
                void changeColumn(column.id, {
                  name: column.name,
                  done: column.done,
                  expected_revision: column.revision,
                });
              }}
            >
              <label>
                {tr("名称")}
                <input
                  required
                  maxLength={160}
                  value={column.name}
                  onChange={(e) =>
                    setColumn({
                      ...column,
                      name: e.target.value,
                    })
                  }
                />
              </label>
              <label className="column-completion-row">
                <input
                  type="checkbox"
                  checked={column.done}
                  onChange={(e) =>
                    setColumn({ ...column, done: e.target.checked })
                  }
                />
                <span>
                  <strong>{tr("完成列")}</strong>
                  <small>
                    {tr("移入此列的任务视为已完成，不再计入待处理。")}
                  </small>
                </span>
              </label>
              <div className="column-dialog-actions">
                <Button disabled={busy}>{tr("保存")}</Button>
              </div>
              {column.id && (
                <>
                  <label>
                    {tr("归档迁移目标")}
                    <SelectMenu
                      label={tr("归档迁移目标")}
                      value={target}
                      onChange={setTarget}
                      options={[
                        { value: "", label: tr("选择目标列") },
                        ...(board?.columns || [])
                          .filter((c) => !c.archived && c.id !== column.id)
                          .map((c) => ({ value: c.id, label: columnName(c) })),
                      ]}
                    />
                  </label>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      void changeColumn(column.id, {
                        action: "archive",
                        target_id: target,
                        expected_revision: column.revision,
                      })
                    }
                  >
                    {tr("归档列")}
                  </Button>
                </>
              )}
              {error && (
                <p className="error-text" role="alert">
                  {tr(error)}
                </p>
              )}
            </form>
          )}
        </DialogContent>
      </Dialog>
      {delegating && (
        <DelegationManager meta={meta} onClose={() => setDelegating(false)} />
      )}
      <Dialog open={reporting} onOpenChange={setReporting}>
        <DialogContent className="info-dialog report-hub-dialog">
          <DialogTitle className="modal-title">{tr("上报进展")}</DialogTitle>
          <DialogDescription className="sr-only">
            {tr("关联任务并记录本次成果")}
          </DialogDescription>
          {selected && (
            <ReportCompose
              meta={meta}
              initialTodo={selected}
              onDone={() => {
                setReporting(false);
                void open(selected.id);
                void load();
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
