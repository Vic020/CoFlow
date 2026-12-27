"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { AlertCircle, CheckCheck, ChevronRight, LoaderCircle, X } from "lucide-react";
import { usePathname } from "next/navigation";
import type { AssistantTask } from "@/lib/assistant-tasks";
import {
  contextTaskMessage,
  pendingContextTask,
  type AIConversation,
} from "@/lib/assistant";
import { request } from "@/lib/types";
import { publicDemo } from "@/lib/runtime";
import {
  AIOperationStore,
  conversationStep,
  operationActive,
  type ContextOperationInput,
  failureCount,
  digestFailed,
  failureKeys,
  failureReadKey,
  readFailureKeys,
  taskFailureKey,
} from "@/lib/ai-operations";
import {
  digestActive,
  digestStatuses,
  modules,
  type DigestStatus,
} from "@/lib/activity-digest";
import { TurnDetails } from "./assistant-run";
import { useAssistant } from "./assistant-provider";
import { OperationCard, ChatFailure, DigestFailure } from "./assistant-operation-card";
import { useI18n } from "./i18n-provider";
import { Button } from "./ui/button";
import { ContentSkeleton } from "./ui/loading-status";

// A different tab can change the login between rendering and fetching.
function taskHeaders(identity: string) {
  const [mode, user, team] = identity.split(":");
  if (
    mode !== "team" ||
    !team ||
    !user ||
    team === "undefined" ||
    user === "undefined"
  )
    return undefined;
  return { "X-CoFlow-CLI-User": user, "X-CoFlow-CLI-Team": team };
}

// Activity briefs also run on login and on a schedule. They belong to this
// membership across sessions and should never be copied to sessionStorage.
function useDigestStatus(identity: string) {
  const [digest, setDigest] = useState<DigestStatus | null>(null);
  const sequence = useRef(0);
  const publishDigest = useCallback((run: DigestStatus | null) => {
    sequence.current++;
    if (!run) {
      setDigest(null);
      return;
    }
    const { id, state, current, done, modules, error, failed, batches, saved } = run;
    setDigest((prev) =>
      prev?.id === id &&
      prev.state === state &&
      prev.current === current &&
      prev.done === done
        ? prev
        : { id, state, current, done, modules, error, failed, saved,
            batches: batches?.filter((batch) => batch.state === "failed") },
    );
  }, []);
  const active = digestActive(digest);
  useEffect(() => {
    const headers = taskHeaders(identity);
    if (publicDemo || !headers) return;
    let pending = false;
    const refresh = async () => {
      // The summary page already polls its own detailed status.
      if (
        pending ||
        document.hidden ||
        document.querySelector(".activity-digest")
      )
        return;
      pending = true;
      const id = ++sequence.current;
      try {
        const { run } = await request<{ run: DigestStatus | null }>(
          "/assistant/activity-digest?progress=1",
          {
            cache: "no-store",
            headers,
          },
        );
        if (id === sequence.current) publishDigest(run);
      } catch (e) {
        if (
          id === sequence.current &&
          [401, 403, 409].includes((e as { status: number }).status)
        )
          publishDigest(null);
      } finally {
        pending = false;
      }
    };
    if (!active) void refresh();
    const timer = active ? window.setInterval(refresh, 3000) : undefined;
    window.addEventListener("focus", refresh);
    window.addEventListener("coflow:operations-open", refresh);
    return () => {
      sequence.current++;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("coflow:operations-open", refresh);
    };
  }, [identity, active, publishDigest]);
  return { digest, publishDigest };
}
export function useAIOperations(identity: string) {
  const status = useDigestStatus(identity);
  const key = failureReadKey(identity);
  const [acknowledged, setAcknowledged] = useState<string[] | null>(null);
  const dismissKey = "coflow:ai-failures-dismissed:" + identity;
  const [dismissed, setDismissed] = useState<string[]>([]);
  useEffect(() => {
    try {
      setDismissed(readFailureKeys(sessionStorage.getItem(dismissKey)));
    } catch {
      setDismissed([]);
    }
  }, [dismissKey]);
  useEffect(() => {
    const read = () => {
      try {
        setAcknowledged(readFailureKeys(localStorage.getItem(key)));
      } catch {
        setAcknowledged([]);
      }
    };
    const sync = (e: StorageEvent) => {
      if (e.key === key) read();
    };
    read();
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key]);
  const [, render] = useState(0);
  const store = useRef<AIOperationStore | null>(null);
  if (!store.current) {
    const headers = taskHeaders(identity);
    store.current = new AIOperationStore(
      (path, init) => request(path, { ...init, headers }),
      () => render((v) => v + 1),
      () => {
        window.dispatchEvent(new Event("coflow-knowledge-change"));
        window.dispatchEvent(new Event("coflow:assistant-change"));
      },
      publicDemo,
      !!headers,
    );
  }
  const current = store.current;
  useEffect(() => {
    current.alive = true;
    const key = "coflow:ai-operations:" + identity;
    try {
      current.restore(JSON.parse(sessionStorage.getItem(key) || "[]"));
    } catch {}
    current.changed = () => {
      render((v) => v + 1);
      try {
        sessionStorage.setItem(key, JSON.stringify(current.snapshot()));
      } catch {}
    };
    let active = true;
    const sync = () => {
      if (active) void current.syncTasks().catch(() => {});
    };
    sync();
    const timer = setInterval(() => {
      if (active && current.watching)
        void current.syncTasks(true).catch(() => {});
    }, 1400);
    window.addEventListener("focus", sync);
    window.addEventListener("coflow:operations-open", sync);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", sync);
      window.removeEventListener("coflow:operations-open", sync);
      current.dispose();
    };
  }, [current, identity]);
  const failedChats = current.failedChats;
  const failures = failureKeys(
    current.alertableOperations,
    failedChats,
    status.digest,
  );
  const unreadFailures = acknowledged
    ? failures.filter((id) => !acknowledged.includes(id))
    : [];
  // Dismiss the floating reminder for these attempts in this tab only.
  // Sidebar badges follow the separate, explicit read action.
  function dismissFailureAlert() {
    setDismissed(unreadFailures);
    try {
      sessionStorage.setItem(dismissKey, JSON.stringify(unreadFailures));
    } catch {}
  }
  function markFailuresRead() {
    // Only scoped task identifiers and timestamps, never errors or content.
    const previous = (acknowledged || []).filter(
      (id) => !failures.includes(id),
    );
    const keys = [...previous, ...failures].slice(-128);
    setAcknowledged(keys);
    try {
      localStorage.setItem(key, JSON.stringify(keys));
    } catch {}
  }
  return {
    ...status,
    operations: current.records,
    operationListState: current.listState,
    failedChats,
    failures,
    unreadFailures,
    dismissFailureAlert,
    hasFailureAlert: unreadFailures.some((id) => !dismissed.includes(id)),
    markFailuresRead,
    observeChat: (task: AssistantTask) => current.observeChat(task),
    loadOperation: (id: string) => current.loadOperation(id),
    startOperation: (v: ContextOperationInput) => current.start(v),
    stopOperation: (id: string) => current.stop(id),
    retryOperation: (id: string) => current.retry(id),
    canRetryOperation: (id: string) => current.canRetry(id),
  };
}
export function OperationBadge({ failuresOnly = false }: { failuresOnly?: boolean }) {
  const ai = useAssistant(),
    { t } = useI18n();
  const count = ai.unreadFailures.length;
  if (count) {
    const label = t("未读失败任务 {count} 项", { count });
    return (
      <span
        className="ai-operation-count ai-failure-count"
        role="status"
        aria-label={label}
        title={label}
      >
        {count}
      </span>
    );
  }
  if (failuresOnly) return null;
  const active = ai.operations.filter(operationActive).length;
  return active ? (
    <span
      className="ai-operation-count"
      role="status"
      aria-label={t("{count} 个 AI 任务运行中", { count: active })}
    >
      {active}
    </span>
  ) : null;
}
export function OperationProgress() {
  const ai = useAssistant(),
    { t } = useI18n();
  const active = ai.operations.filter(operationActive);
  const job =
    active.find((v) => v.steps.some((x) => x.state === "running")) ||
    active.at(-1);
  const [dialog, setDialog] = useState<HTMLElement | null>(null);
  const digest = ai.digest;
  const hasBrief = digestActive(digest);
  const running = !!job || hasBrief;
  const assistantPage = usePathname().replace(/\/$/, "") === "/assistant";
  const countFailed = ai.unreadFailures.length;
  const showAlert = ai.hasFailureAlert && !ai.panel && !assistantPage;
  useEffect(() => {
    if (!running && !showAlert) return;
    // Radix makes everything outside the active dialog inert. Keep the
    // shortcut inside an open source dialog, then return it to the page.
    function sync() {
      const dialogs = document.querySelectorAll<HTMLElement>(
        '[role="dialog"][data-state="open"]',
      );
      const top = dialogs[dialogs.length - 1];
      setDialog(
        top?.matches(".detail-dialog,.todo-detail-dialog,.calendar-dialog")
          ? top
          : null,
      );
    }
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { childList: true });
    return () => observer.disconnect();
  }, [running, showAlert]);
  if (showAlert && !running) {
    const alert = (
      <div className="ai-task-float ai-failure-float">
        <button type="button" onClick={() => ai.setManager("operations")}>
          <AlertCircle size={15} aria-hidden />
          <span role="status">
            {t("AI 任务失败 · {count}", { count: countFailed })}
          </span>
          <ChevronRight size={14} aria-hidden />
        </button>
        <button
          type="button"
          title={t("关闭失败提醒")}
          aria-label={t("关闭失败提醒")}
          onClick={ai.dismissFailureAlert}
        >
          <X size={14} aria-hidden />
        </button>
      </div>
    );
    return dialog?.isConnected ? createPortal(alert, dialog) : alert;
  }
  if (!job) {
    if (!digest || !hasBrief) return null;
    const link = (
      <Link
        className="ai-task-float digest-task-float"
        href="/inbox?view=summary"
        aria-label={t("查看总结进度")}
      >
        <LoaderCircle size={15} className="animate-spin" aria-hidden />
        <span aria-live="polite">
          <strong>{t("AI 总结")}</strong> {digest.done}/{digest.modules.length}
          <small>
            {digest.current
              ? t(modules[digest.current])
              : t(digestStatuses[digest.state])}
          </small>
        </span>
        <ChevronRight size={14} aria-hidden />
        <i
          style={{ width: (100 * digest.done) / digest.modules.length + "%" }}
        />
      </Link>
    );
    return dialog?.isConnected ? createPortal(link, dialog) : link;
  }
  const totalActive = active.length + Number(hasBrief);
  const step = job.steps.find((s) => s.state === "running");
  const processed = job.completed + failureCount(job);
  const label = t(
    job.rateLimited
      ? "限流中，稍后自动继续"
      : job.status === "stopping"
        ? "正在停止"
        : job.kind === "organize"
          ? "AI 整理"
          : "AI 提取",
  );
  const count =
    job.total > 0
      ? processed + "/" + job.total
      : t(job.queued ? "正在排队" : "正在读取范围");
  const control = (
    <button
      type="button"
      className="ai-task-float"
      aria-label={[t("查看运行任务"), label, count].join(" ")}
      onClick={() => ai.setManager("operations")}
    >
      <LoaderCircle size={15} className="animate-spin" aria-hidden />
      <span aria-live="polite">
        <strong>{label}</strong>
        {" " + count}
        {totalActive > 1 &&
          " · " + t("{count} 项运行中", { count: totalActive })}
        {step?.title && <small>{step.title}</small>}
      </span>
      <ChevronRight size={14} aria-hidden />
      {job.total > 0 && (
        <i style={{ width: (100 * processed) / job.total + "%" }} />
      )}
    </button>
  );
  return dialog?.isConnected ? createPortal(control, dialog) : control;
}
export function ContextTaskNotice({
  conversation: c,
}: {
  conversation: AIConversation;
}) {
  const ai = useAssistant();
  const { t } = useI18n();
  const [loading, setLoading] = useState(false);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState("");
  const operation = ai.operations.find((v) => conversationStep(v, c) !== -1);
  const taskID = !missing && (operation?.id || c.context_task?.id);
  const step = operation?.steps[conversationStep(operation, c)];
  const state = step?.state ?? c.context_task?.step_status;
  const running =
    !!taskID &&
    (state === "running" || state === "pending") &&
    (operation
      ? operationActive(operation)
      : ["queued", "running", "stopping"].includes(
          c.context_task?.status ?? "",
        ));
  const scope = new URLSearchParams({ filters: "1" });
  for (const key of ["project", "domain", "member"]) {
    const value = c.unanswered?.context?.[key];
    if (value) scope.set(key, value);
  }
  async function openTask(id: string) {
    setLoading(true);
    setError("");
    try {
      if (await ai.loadOperation(id)) ai.setManager("operations");
      else setMissing(true);
    } catch (e) {
      if ((e as { status?: number }).status === 404) setMissing(true);
      else setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  return (
    <div className="ai-turn ai-pending">
      <div className="ai-user-message">
        {c.title.startsWith("Organize Context automatically")
          ? t("Context 提取与整理")
          : c.title}
      </div>
      <TurnDetails
        number={1}
        workflow="context"
        events={c.last_failure?.run}
        running={running}
        failure={c.last_failure?.code}
      />
      <div className="ai-context-notice" role="status">
        <p>
          {running
            ? t("该来源正在后台处理。")
            : state === "completed"
              ? t("该来源已处理，请刷新会话查看结果。")
              : step?.error ? t(step.error) : t(contextTaskMessage(c))}
        </p>
        {error && <p role="alert">{t(error)}</p>}
        <div>
          {taskID ? (
            <Button
              size="sm"
              variant="outline"
              disabled={loading}
              onClick={() => void openTask(taskID)}
            >
              {t("查看运行任务")}
            </Button>
          ) : (
            <Button asChild size="sm" variant="outline">
              <Link
                href={"/context?" + scope}
                onClick={() => ai.setPanel(false)}
              >
                {t("回到 Context 重新选择来源")}
              </Link>
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void ai.openConversation(c.id)}
          >
            {t("刷新会话")}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function AssistantOperations({ onOpen }: { onOpen: () => void }) {
  const ai = useAssistant();
  const { t } = useI18n();
  const refresh = () => window.dispatchEvent(new Event("coflow:operations-open"));
  useEffect(() => { refresh(); }, []);
  if (!ai.operations.length && !ai.failedChats.length && !ai.digest && ai.operationListState !== "ready") {
    return (
      <section className="ai-manager-body ai-operations" aria-label={t("运行任务")}>
        {ai.operationListState === "loading" ? <ContentSkeleton rows={2} /> : (
          <div className="operation-batch-error">
            <p role="alert" className="operation-reason">{t("无法加载运行任务")}</p>
            <Button type="button" variant="outline" size="sm" onClick={refresh}>{t("重试")}</Button>
          </div>
        )}
      </section>
    );
  }
  return <OperationList onOpen={onOpen} />;
}

function OperationList({ onOpen }: { onOpen: () => void }) {
  const ai = useAssistant(),
    { t: tr } = useI18n();
  const target = useRef<HTMLDetailsElement>(null);
  const focused =
    ai.current && pendingContextTask(ai.current) ? ai.current : null;
  const operation =
    focused && ai.operations.find((v) => conversationStep(v, focused) !== -1);
  const count = ai.unreadFailures.length;
  const [filter, setFilter] = useState(
    count > 0 && !focused && !ai.operations.some(operationActive),
  );
  const failedOnly = filter && ai.failures.length > 0;
  const records = failedOnly
    ? ai.operations.filter(
        (v) => v.status === "failed" && ai.failures.includes(taskFailureKey(v)),
      )
    : ai.operations;
  const [initialFailure] = useState(() =>
    failedOnly
      ? records.find((v) => ai.unreadFailures.includes(taskFailureKey(v)))
      : null,
  );
  const taskID =
    operation?.id ?? focused?.context_task?.id ?? initialFailure?.id;
  const stepIndex =
    operation && focused
      ? conversationStep(operation, focused)
      : (initialFailure?.steps.findIndex((step) => step.state === "failed") ??
        -1);
  useEffect(() => {
    const task = target.current;
    if (task) {
      task.open = true;
      task.querySelector("summary")?.focus({ preventScroll: true });
      (task.querySelector("[data-current-step]") || task).scrollIntoView({
        block: "nearest",
      });
    }
  }, []);
  return (
    <section
      className="ai-manager-body ai-operations"
      aria-label={tr("运行任务")}
    >
      {!!ai.failures.length && (
        <div className="ai-failure-tools">
          <div role="group" aria-label={tr("任务筛选")}>
            <button type="button" aria-pressed={!failedOnly} onClick={() => setFilter(false)}>
              {tr("全部")} <span>{ai.operations.length + ai.failedChats.length + (ai.digest ? 1 : 0)}</span>
            </button>
            <button type="button" aria-pressed={failedOnly} onClick={() => setFilter(true)}>
              <AlertCircle size={14} aria-hidden />
              {tr("只看失败")} <span>{ai.failures.length}</span>
            </button>
          </div>
          {count > 0 && (
            <button type="button" onClick={ai.markFailuresRead}>
              <CheckCheck size={15} aria-hidden />
              {tr("全部标为已读")}
            </button>
          )}
        </div>
      )}
      {ai.digest && (digestFailed(ai.digest) ? (
        <DigestFailure run={ai.digest} onOpen={onOpen} />
      ) : !failedOnly && (
        <Link
          href="/inbox?view=summary"
          className="digest-task-link"
          data-unread={ai.unreadFailures.includes("digest:" + ai.digest.id)}
          onClick={onOpen}
        >
          <strong>{tr("AI 总结")}</strong>
          <span>
            {tr(digestStatuses[ai.digest.state])} · {ai.digest.done}/
            {ai.digest.modules.length}
          </span>
          <ChevronRight size={15} />
        </Link>
      ))}
      {ai.failedChats.map((chat) => (
        <ChatFailure key={chat.id} chat={chat} onOpen={onOpen} />
      ))}
      {!ai.digest && !ai.operations.length && !ai.failedChats.length && (
        <p className="empty-state">
          {tr(
            "还没有 AI 操作。从 Context、Todo 或 Calendar 发起后会显示在这里。",
          )}
        </p>
      )}
      {records.map((v) => (
        <OperationCard
          key={v.id}
          task={v}
          target={v.id === taskID ? target : undefined}
          currentIndex={v.id === taskID ? stepIndex : -1}
          onOpen={onOpen}
        />
      ))}
    </section>
  );
}
