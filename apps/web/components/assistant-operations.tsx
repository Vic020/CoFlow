"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ChevronRight, LoaderCircle } from "lucide-react";
import type { AIConversation } from "@/lib/assistant";
import { request } from "@/lib/types";
import { publicDemo } from "@/lib/runtime";
import {
  AIOperationStore,
  operationActive,
  type ContextOperationInput,
  failureCount,
} from "@/lib/ai-operations";
import {
  digestActive,
  digestStatuses,
  modules,
  type DigestStatus,
} from "@/lib/activity-digest";
import { RunDetails } from "./assistant-run";
import { useAssistant } from "./assistant-provider";
import { AssistantAnswer } from "./markdown";
import { useI18n } from "./i18n-provider";
import { Button } from "./ui/button";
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
    const { id, state, current, done, modules } = run;
    setDigest((prev) =>
      prev?.id === id &&
      prev.state === state &&
      prev.current === current &&
      prev.done === done
        ? prev
        : { id, state, current, done, modules },
    );
  }, []);
  const active = digestActive(digest);
  useEffect(() => {
    const [mode, user, team] = identity.split(":");
    if (
      publicDemo ||
      mode !== "team" ||
      !team ||
      !user ||
      team === "undefined" ||
      user === "undefined"
    )
      return;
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
            headers: { "X-CoFlow-CLI-User": user, "X-CoFlow-CLI-Team": team },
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
  const [, render] = useState(0);
  const store = useRef<AIOperationStore | null>(null);
  if (!store.current)
    store.current = new AIOperationStore(
      request,
      () => render((v) => v + 1),
      () => {
        window.dispatchEvent(new Event("coflow-knowledge-change"));
        window.dispatchEvent(new Event("coflow:assistant-change"));
      },
      publicDemo,
      identity.startsWith("team:"),
    );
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
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", sync);
      current.dispose();
    };
  }, [current, identity]);
  return {
    ...status,
    operations: current.records,
    startOperation: (v: ContextOperationInput) => current.start(v),
    stopOperation: (id: string) => current.stop(id),
    retryOperation: (id: string) => current.retry(id),
    canRetryOperation: (id: string) => current.canRetry(id),
  };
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
  useEffect(() => {
    if (!running) return;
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
  }, [running]);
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
const statuses = {
  running: "运行中",
  stopping: "正在停止",
  completed: "已完成",
  failed: "失败",
  stopped: "已停止",
  unconfirmed: "状态待确认",
} as const;
// Only read the saved explanation on demand. Polling and browser storage
// never receive the text of every source conversation.
function SourceConversation({
  id,
  onOpen,
}: {
  id: string;
  onOpen: () => void;
}) {
  const ai = useAssistant();
  const { t } = useI18n();
  const [reply, setReply] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  return (
    <details
      onToggle={async (e) => {
        if (!e.currentTarget.open || loading || reply) return;
        setLoading(true);
        setError("");
        try {
          const conversation = await request<AIConversation>(
            "/assistant/conversations/" + encodeURIComponent(id),
            { cache: "no-store" },
          );
          setReply(conversation.turns?.[0]?.reply || "");
        } catch (e) {
          setError((e as Error).message);
        } finally {
          setLoading(false);
        }
      }}
    >
      <summary>{t("处理说明")}</summary>
      {reply && <AssistantAnswer mode="operation">{reply}</AssistantAnswer>}
      {error && <p role="alert">{t(error)}</p>}
      <Button
        size="sm"
        variant="ghost"
        disabled={ai.busy || loading}
        onClick={() => void ai.openConversation(id).then(onOpen)}
      >
        {t("查看助手记录")}
      </Button>
    </details>
  );
}
export function AssistantOperations({ onOpen }: { onOpen: () => void }) {
  const ai = useAssistant(),
    { t: tr, date } = useI18n();
  useEffect(() => {
    window.dispatchEvent(new Event("coflow:operations-open"));
  }, []);
  return (
    <section
      className="ai-manager-body ai-operations"
      aria-label={tr("运行任务")}
    >
      {ai.digest && (
        <Link
          href="/inbox?view=summary"
          className="digest-task-link"
          onClick={onOpen}
        >
          <strong>{tr("AI 总结")}</strong>
          <span>
            {tr(digestStatuses[ai.digest.state])} · {ai.digest.done}/
            {ai.digest.modules.length}
          </span>
          <ChevronRight size={15} />
        </Link>
      )}
      {(!ai.digest || ai.operations.length > 0) && (
        <p className="muted">{tr("本次会话 · 点击任务查看详情")}</p>
      )}
      {!ai.digest && !ai.operations.length && (
        <p className="empty-state">
          {tr(
            "还没有 AI 操作。从 Context、Todo 或 Calendar 发起后会显示在这里。",
          )}
        </p>
      )}
      {ai.operations.map((v) => (
        <details key={v.id} className="ai-operation" data-state={v.status}>
          <summary className="ai-operation-summary">
            <span className="ai-operation-heading">
              <ChevronRight size={14} className="ai-operation-chevron" />
              <strong>
                {tr(v.kind === "organize" ? "AI 整理" : "AI 提取")}
              </strong>
              <small className="ai-operation-source">
                {tr("来自 {module}", {
                  module: v.origin.split("?")[0].includes("/todo")
                    ? "Todo"
                    : v.origin.split("?")[0].includes("/calendar")
                      ? "Calendar"
                      : v.origin.split("?")[0].includes("/context")
                        ? "Context"
                        : "Timeline",
                })}
              </small>
              <span className="ai-operation-state" role="status">
                {tr(
                  v.rateLimited
                    ? "限流中，稍后自动继续"
                    : v.queued
                      ? "正在排队"
                      : statuses[v.status],
                )}
              </span>
              <time dateTime={v.started_at}>
                {date(v.started_at, { hour: "2-digit", minute: "2-digit" })}
              </time>
            </span>
            <span className="ai-operation-progress">
              <span>
                {v.total
                  ? tr("已处理 {done}/{total}", {
                      done: v.completed + failureCount(v),
                      total: v.total,
                    })
                  : tr(
                      v.queued
                        ? "未开始"
                        : v.status === "running"
                          ? "正在读取范围"
                          : "未处理文档",
                    )}
              </span>
              <span>
                {failureCount(v) > 0 &&
                  tr("{count} 项失败", { count: failureCount(v) }) + " · "}
                {tr("已保存 {count} 条", { count: v.saved })}
                {v.review > 0 &&
                  ` · ${tr("待复核 {count} 条", { count: v.review })}`}
              </span>
            </span>
            <span className="ai-operation-meter">
              {operationActive(v) && !!v.total && (
                <progress
                  aria-label={tr("任务进度")}
                  value={v.completed + failureCount(v)}
                  max={v.total}
                />
              )}
            </span>
          </summary>
          <div className="ai-operation-body">
            {v.status === "completed" && v.total === 0 && (
              <p>{tr("当前范围没有可处理的文档。")}</p>
            )}
            {v.status === "unconfirmed" && (
              <p>
                {tr(
                  "页面刷新或身份切换后无法确认在途请求；已发出的请求可能仍保存结果。先查看助手记录和原页面，再决定是否重新发起。",
                )}
              </p>
            )}
            {v.status === "stopping" && (
              <p>{tr("停止后不再处理后续文档；当前请求可能继续保存。")}</p>
            )}
            {v.error && !v.steps.some((step) => step.error === v.error) && (
              <p role="alert">{tr(v.error)}</p>
            )}
            {v.demo && (
              <p className="muted">{tr("离线演示：未调用真实 AI。")}</p>
            )}
            {v.status === "failed" &&
              v.saved > 0 &&
              ai.canRetryOperation(v.id) && (
                <p>
                  {tr("已保留 {count} 条保存结果，可单独重试失败项。", {
                    count: v.saved,
                  })}
                </p>
              )}
            {!!v.tokens && (
              <small>{tr("累计 {count} Token", { count: v.tokens })}</small>
            )}
            <RunDetails events={v.events} />
            <div className="ai-operation-steps">
              <h4>{tr("任务明细（{count} 项）", { count: v.steps.length })}</h4>
              {!v.steps.length ? (
                <p className="muted">
                  {tr("此任务暂无逐项记录，可查看已保存内容或助手历史。")}
                </p>
              ) : (
                <ol>
                  {v.steps.map((step, index) => {
                    const type =
                      (
                        {
                          context: "Context",
                          todo: "Todo",
                          report: "Timeline",
                          calendar: "Calendar",
                        } as Record<string, string>
                      )[step.source_kind] || tr("当前范围");
                    const path = (
                      {
                        context: "/context/?context=",
                        todo: "/todo/?todo=",
                        report: "/?report=",
                        calendar: "/calendar/?event=",
                      } as Record<string, string>
                    )[step.source_kind];
                    const label =
                      step.title ||
                      tr("{type} · 第 {index} 项", { type, index: index + 1 });
                    const status = {
                      pending: "未开始",
                      running: "处理中，等待模型返回",
                      completed: step.results.length
                        ? "已处理"
                        : "未生成保存操作",
                      failed: "失败",
                      unconfirmed: "状态待确认",
                    }[step.state];
                    return (
                      <li key={index} data-state={step.state}>
                        <div className="ai-operation-step-heading">
                          {path && step.source_id ? (
                            <Link
                              href={path + encodeURIComponent(step.source_id)}
                              onClick={onOpen}
                            >
                              {label}
                            </Link>
                          ) : (
                            <strong>{label}</strong>
                          )}
                          <span>{tr(status)}</span>
                        </div>
                        {step.error && (
                          <p className="error-text">
                            {step.error
                              .split(" · ")
                              .map((e) => tr(e))
                              .join(" · ")}
                          </p>
                        )}
                        {step.state === "failed" &&
                          !step.error &&
                          !step.results.length && (
                            <p className="muted">
                              {tr("未收到保存结果，可到原页面核对。")}
                            </p>
                          )}
                        {step.replan && (
                          <p className="muted">
                            {tr("请返回来源页面，核对已保存的内容后重新选择。")}
                          </p>
                        )}
                        {step.conversation_id && (
                          <SourceConversation
                            id={step.conversation_id}
                            key={step.conversation_id}
                            onOpen={onOpen}
                          />
                        )}
                        {v.total > 1 && step.reply && (
                          <details>
                            <summary>{tr("处理说明")}</summary>
                            <AssistantAnswer mode="operation">
                              {step.reply}
                            </AssistantAnswer>
                          </details>
                        )}
                        {!!step.results.length && (
                          <div className="ai-operation-results">
                            <span>
                              {tr("已保存 {count} 条", {
                                count: step.results.length,
                              })}
                            </span>
                            {step.results.map((id, i) => (
                              <Link
                                key={id}
                                href={
                                  "/context/?context=" + encodeURIComponent(id)
                                }
                                onClick={onOpen}
                              >
                                {tr("Context {index}", { index: i + 1 })}
                              </Link>
                            ))}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
            {v.total <= 1 && v.reply && (
              <details>
                <summary>{tr("处理说明")}</summary>
                <AssistantAnswer mode="operation">{v.reply}</AssistantAnswer>
              </details>
            )}
            <div className="ai-operation-actions">
              {operationActive(v) && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={v.status === "stopping"}
                  onClick={() => ai.stopOperation(v.id)}
                >
                  {tr("停止")}
                </Button>
              )}
              {["failed", "stopped"].includes(v.status) &&
                ai.canRetryOperation(v.id) && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => ai.retryOperation(v.id)}
                  >
                    {tr("继续未完成部分")}
                  </Button>
                )}
              <Link href={v.origin} onClick={onOpen}>
                {tr("返回原页面")}
              </Link>
              {v.status === "unconfirmed" && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => ai.setManager("history")}
                >
                  {tr("查看历史对话")}
                </Button>
              )}
              {v.conversations.map((id, i) => (
                <Button
                  key={id}
                  size="sm"
                  variant="ghost"
                  disabled={ai.busy}
                  onClick={() => {
                    void ai.openConversation(id).then(onOpen);
                  }}
                >
                  {tr("助手记录 {index}", { index: i + 1 })}
                </Button>
              ))}
            </div>
            {!!v.results.length && (
              <details>
                <summary>
                  {tr("查看已保存内容（{count}）", { count: v.saved })}
                </summary>
                <div className="ai-operation-results">
                  {v.results.map((id, i) => (
                    <Link
                      key={id}
                      href={"/context/?context=" + encodeURIComponent(id)}
                      onClick={onOpen}
                    >
                      {tr("Context {index}", { index: i + 1 })}
                    </Link>
                  ))}
                </div>
              </details>
            )}
          </div>
        </details>
      ))}
    </section>
  );
}
