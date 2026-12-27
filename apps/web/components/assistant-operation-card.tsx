import { useEffect, useRef, useState, type Ref } from "react";
import Link from "next/link";
import {
  AlertCircle, ArrowUpRight, Check, CheckCircle2, ChevronRight, CircleDashed,
  ClipboardCheck, Copy, Files, LoaderCircle, MessageSquare, RotateCw, Sparkles, Square,
} from "lucide-react";
import {
  operationActive, taskFailureKey,
  type AIOperation, type FailedChat,
} from "@/lib/ai-operations";
import { chatErrorLabel, contextTaskMessage, pendingContextTask, type AIConversation } from "@/lib/assistant";
import { chatTaskDiagnostic, digestTaskDiagnostic, operationDiagnostic } from "@/lib/operation-diagnostic";
import type { DigestStatus } from "@/lib/activity-digest";
import { DigestWarning } from "./digest-run";
import { request } from "@/lib/types";
import { useAssistant } from "./assistant-provider";
import { RunDetails } from "./assistant-run";
import { useI18n } from "./i18n-provider";
import { AssistantAnswer } from "./markdown";
import { Button } from "./ui/button";

const statuses = {
  running: "运行中",
  stopping: "正在停止",
  completed: "已完成",
  failed: "失败",
  stopped: "已停止",
  unconfirmed: "状态待确认",
};
const sources = new Map([
  ["context", { name: "Context", path: "/context/?context=" }],
  ["report", { name: "Timeline", path: "/?report=" }],
  ["todo", { name: "Todo", path: "/todo/?todo=" }],
  ["calendar", { name: "Calendar", path: "/calendar/?event=" }],
]);

function DiagnosticButton({ report }: { report: () => string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  useEffect(() => {
    if (manual) field.current?.select();
  }, [manual]);
  async function copy() {
    const text = report();
    try {
      await navigator.clipboard.writeText(text);
      setManual("");
      setCopied(true);
    } catch {
      setManual(text);
      field.current?.select();
    }
  }
  return (
    <>
      <Button size="sm" type="button" variant="outline" className="operation-copy"
        title={t("复制脱敏诊断")} onClick={copy} data-copied={copied}>
        {copied ? <Check /> : <Copy />}
        <span aria-live="polite">{copied ? t("已复制") : t("复制诊断给 AI")}</span>
      </Button>
      {manual && (
        <div className="operation-manual-copy">
          <label>
            <span role="alert">{t("剪贴板不可用，请手动复制")}</span>
            <textarea ref={field} readOnly value={manual} onFocus={(e) => e.target.select()} />
          </label>
        </div>
      )}
    </>
  );
}

function ConversationButton({ id, onOpen, label }: { id: string; onOpen: () => void; label?: string }) {
  const ai = useAssistant();
  const { t } = useI18n();
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  async function open() {
    setState("loading");
    if (await ai.openConversation(id)) onOpen();
    else setState("error");
  }
  return (
    <>
      <Button size="sm" type="button" variant="outline" onClick={open}
        disabled={ai.busy || state === "loading"}>
        {state === "loading" ? <LoaderCircle className="animate-spin" /> : <MessageSquare />}
        {label ?? t("查看对话")}
      </Button>
      {state === "error" && <span className="operation-open-error" role="alert">{t("未能打开对话")}</span>}
    </>
  );
}

// Only fetch a saved explanation when requested. Opening the task itself
// doesn't download conversation text or submit anything to a model.
function StepExplanation({ id, text }: { id?: string; text?: string }) {
  const { t } = useI18n();
  const [reply, setReply] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  return (
    <details className="operation-notes"
      onToggle={async (e) => {
        if (!e.currentTarget.open || !id || text || loading || reply) return;
        setLoading(true);
        setError("");
        try {
          const conversation = await request<AIConversation>(
            "/assistant/conversations/" + encodeURIComponent(id),
            { cache: "no-store" },
          );
          if (pendingContextTask(conversation)) setError(contextTaskMessage(conversation));
          else setReply(conversation.turns?.[0]?.reply || t("暂无处理说明"));
        } catch (e) {
          setError((e as Error).message);
        } finally {
          setLoading(false);
        }
      }}>
      <summary>{t("处理说明")}{loading && <LoaderCircle size={13} className="animate-spin" />}</summary>
      {(text || reply) && <AssistantAnswer mode="operation">{text || reply}</AssistantAnswer>}
      {error && <p role="alert">{t(error)}</p>}
    </details>
  );
}

function SavedResults({ ids }: { ids: string[] }) {
  const { t } = useI18n();
  return (
    <div className="ai-operation-results">
      {ids.map((id, i) => (
        <Link key={id} href={"/context/?context=" + encodeURIComponent(id)}
          target="_blank" rel="noopener noreferrer" prefetch={false}>
          {t("Context {index}", { index: i + 1 })}<ArrowUpRight size={13} />
        </Link>
      ))}
    </div>
  );
}

type Translate = ReturnType<typeof useI18n>["t"];
function reason(error: string | undefined, t: Translate) {
  if (!error) return t("未记录具体原因");
  return [...new Set(error.split(" · ").map((e) => t(e.trim())))].join(" · ");
}

function StepRow({ task, index, current, onOpen }: {
  task: AIOperation; index: number; current: boolean; onOpen: () => void;
}) {
  const { t } = useI18n();
  const step = task.steps[index];
  const source = sources.get(step.source_kind);
  const href = source && step.source_id && source.path + encodeURIComponent(step.source_id);
  const failed = step.state === "failed";
  const Icon = failed ? AlertCircle : step.state === "completed" ? CheckCircle2 :
    step.state === "running" ? LoaderCircle : CircleDashed;
  const status = {
    pending: "未开始",
    running: "处理中，等待模型返回",
    completed: step.results.length ? "已处理" : "未生成保存操作",
    failed: "失败",
    unconfirmed: "状态待确认",
  }[step.state];
  const text = step.reply || (task.total === 1 ? task.reply : "");
  const thread = step.conversation_id;
  return (
    <li data-state={step.state} data-current-step={current ? "" : undefined} value={index + 1}>
      <Icon className={"operation-step-icon" + (step.state === "running" ? " animate-spin" : "")}
        size={17} aria-hidden />
      <div className="operation-step-info">
        <div className="ai-operation-step-heading">
          <span className="operation-step-number">#{index + 1}</span>
          <span>{source?.name || t("当前范围")}</span>
          {step.title && <strong>{step.title}</strong>}
          {!failed && <span className="operation-step-state">{t(status)}</span>}
        </div>
        {failed && (
          <p className="operation-reason">
            <span className="sr-only">{t("失败")}</span>
            {reason(step.error || (task.total === 1 ? task.error : ""), t)}
          </p>
        )}
        {step.replan && <span className="operation-replan">{t("需重新选择来源")}</span>}
      </div>
      <div className="operation-step-actions">
        {href && (
          <Button size="sm" variant={failed ? "default" : "ghost"} asChild>
            <Link href={href} target="_blank" rel="noopener noreferrer" prefetch={false}>
              {t("打开来源")}<ArrowUpRight />
            </Link>
          </Button>
        )}
        {thread && <ConversationButton id={thread} onOpen={onOpen} />}
        {failed && <DiagnosticButton report={() => operationDiagnostic(task, index)} />}
      </div>
      {(text || thread || step.results.length > 0) && (
        <div className="operation-step-more">
          {(text || thread) && <StepExplanation key={thread} id={thread} text={text} />}
          {step.results.length > 0 && (
            <>
              {failed && <span>{t("已保存 {count} 条", { count: step.results.length })}</span>}
              <SavedResults ids={step.results} />
            </>
          )}
        </div>
      )}
    </li>
  );
}

export function DigestFailure({ run, onOpen }: { run: DigestStatus; onOpen: () => void }) {
  const ai = useAssistant();
  const { t } = useI18n();
  return (
    <article className="ai-failed-chat" data-unread={ai.unreadFailures.includes("digest:" + run.id)}>
      <div className="operation-step-info">
        <div className="ai-operation-step-heading">
          <AlertCircle size={16} aria-label={t("失败")} />
          <strong>{t("AI 总结")}</strong>
          <span>{t("已处理 {done}/{total} 个模块", { done: run.done, total: run.modules.length })}</span>
        </div>
        <p className="operation-reason"><DigestWarning run={run} /></p>
      </div>
      <div className="operation-step-actions">
        <Button size="sm" variant="outline" asChild>
          <Link href="/inbox?view=summary" onClick={onOpen}>{t("查看总结")}<ArrowUpRight /></Link>
        </Button>
        <DiagnosticButton report={() => digestTaskDiagnostic(run)} />
      </div>
    </article>
  );
}

export function ChatFailure({ chat, onOpen }: { chat: FailedChat; onOpen: () => void }) {
  const ai = useAssistant();
  const { t, date } = useI18n();
  const title = ai.conversations.find((c) => c.id === chat.conversation_id)?.title;
  return (
    <article className="ai-failed-chat" data-unread={ai.unreadFailures.includes(taskFailureKey(chat, "chat"))}>
      <div className="operation-step-info">
        <div className="ai-operation-step-heading">
          <AlertCircle size={16} aria-label={t("失败")} />
          <strong>{title || t("AI 对话")}</strong>
          <time dateTime={chat.updated_at}>{date(chat.updated_at, { hour: "2-digit", minute: "2-digit" })}</time>
        </div>
        <p className="operation-reason">{reason(chatErrorLabel(chat.error || ""), t)}</p>
      </div>
      <div className="operation-step-actions">
        <ConversationButton id={chat.conversation_id} onOpen={onOpen} />
        <DiagnosticButton report={() => chatTaskDiagnostic(chat)} />
      </div>
    </article>
  );
}

function TaskSummary({ task, failed }: { task: AIOperation; failed: number[] }) {
  const { t, date } = useI18n();
  const active = operationActive(task);
  const first = task.steps[failed[0]];
  const done = task.completed + failed.length;
  const origin = task.origin.split("?")[0].replace(/\/$/, "");
  const module = origin === "/todo" ? "Todo" : origin === "/calendar" ? "Calendar" :
    origin === "/context" ? "Context" : "Timeline";
  const Icon = task.kind === "organize" ? Files : Sparkles;
  const status = task.rateLimited ? "限流中，稍后自动继续" : task.queued ? "正在排队" : statuses[task.status];
  return (
    <summary className="ai-operation-summary">
      <span className="operation-kind"><Icon size={18} /></span>
      <span className="ai-operation-heading">
        <strong>{t(task.kind === "organize" ? "AI 整理" : "AI 提取")}</strong>
        <span className="ai-operation-source">{t("来自 {module}", { module })}</span>
        <span className="ai-operation-state" role="status">
          {task.status === "failed" && <AlertCircle size={13} />}
          {task.status === "failed" && first ? t("{count} 项失败", { count: failed.length }) : t(status)}
        </span>
      </span>
      <time dateTime={task.started_at} title={date(task.started_at)}>
        {date(task.started_at, { hour: "2-digit", minute: "2-digit" })}
      </time>
      <ChevronRight size={16} className="ai-operation-chevron" />
      <span className="ai-operation-progress">
        <span>{task.total ? t("已处理 {done}/{total}", { done, total: task.total })
          : t(task.queued ? "未开始" : task.status === "running" ? "正在读取范围" : "未处理文档")}</span>
        <span>{t("已保存 {count} 条", { count: task.saved })}</span>
        {task.review > 0 && <span>{t("待复核 {count} 条", { count: task.review })}</span>}
        {!!task.tokens && <span>{t("累计 {count} Token", { count: task.tokens })}</span>}
      </span>
      {active && !!task.total && <progress aria-label={t("任务进度")} value={done} max={task.total} />}
      {(first || task.status === "failed") && (
        <span className="operation-issue-preview">
          {first && <strong>#{failed[0] + 1} {first.title || sources.get(first.source_kind)?.name}</strong>}
          <span>{reason(first ? first.error || (task.total === 1 ? task.error : "") : task.error, t)}</span>
        </span>
      )}
    </summary>
  );
}

export function OperationCard({ task, currentIndex, target, onOpen }: {
  task: AIOperation; currentIndex: number; target?: Ref<HTMLDetailsElement>; onOpen: () => void;
}) {
  const ai = useAssistant();
  const { t } = useI18n();
  const [open, setOpen] = useState(!!target);
  const failed: number[] = [], rest: number[] = [];
  task.steps.forEach((s, i) => (s.state === "failed" ? failed : rest).push(i));
  const [showRest, setShowRest] = useState(() => rest.includes(currentIndex));
  const active = operationActive(task);
  const retryable = ["failed", "stopped"].includes(task.status) && ai.canRetryOperation(task.id);
  const batchError = task.error && !failed.some((i) =>
    task.steps[i].error === task.error || (task.total === 1 && !task.steps[i].error)
  );
  const batchFailed = task.status === "failed" && !failed.length;
  function rows(indices: number[]) {
    return (
      <ol className="ai-operation-steps">
        {indices.map((index) => (
          <StepRow key={index} index={index} task={task} current={currentIndex === index} onOpen={onOpen} />
        ))}
      </ol>
    );
  }
  return (
    <details className="ai-operation" data-state={task.status}
      data-unread={ai.unreadFailures.includes(taskFailureKey(task))}
      ref={target} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <TaskSummary task={task} failed={failed} />
      {open && (
        <div className="ai-operation-body">
          {task.status === "completed" && task.total === 0 && <p>{t("当前范围没有可处理的文档。")}</p>}
          {task.status === "unconfirmed" && (
            <p>{t("页面刷新或身份切换后无法确认在途请求；已发出的请求可能仍保存结果。先查看助手记录和原页面，再决定是否重新发起。")}</p>
          )}
          {task.status === "stopping" && <p>{t("停止后不再处理后续文档；当前请求可能继续保存。")}</p>}
          {task.demo && <p>{t("离线演示：未调用真实 AI。")}</p>}
          {(batchFailed || batchError) && (
            <div className="operation-batch-error">
              <p role="alert" className="operation-reason">{reason(task.error, t)}</p>
              <DiagnosticButton report={() => operationDiagnostic(task)} />
            </div>
          )}
          {!!failed.length && rows(failed)}
          {!!rest.length && (failed.length || batchFailed ? (
            <details className="operation-rest" open={showRest} onToggle={(e) => setShowRest(e.currentTarget.open)}>
              <summary><ClipboardCheck size={15} />{t("其他任务项（{count}）", { count: rest.length })}<ChevronRight size={14} /></summary>
              {showRest && rows(rest)}
            </details>
          ) : rows(rest))}
          {!task.steps.length && task.total > 0 && <p>{t("此任务暂无逐项记录，可查看已保存内容或助手历史。")}</p>}
          {!task.steps.length && task.reply && <StepExplanation text={task.reply} />}
          <div className="ai-operation-actions">
            {active && (
              <Button size="sm" variant="outline" disabled={task.status === "stopping"} onClick={() => ai.stopOperation(task.id)}>
                <Square />{t("停止")}
              </Button>
            )}
            {retryable && (
              <Button size="sm" variant="outline" onClick={() => ai.retryOperation(task.id)}>
                <RotateCw />{t("继续未完成部分")}
              </Button>
            )}
            <RunDetails events={task.events} />
            {!!task.results.length && (
              <details className="operation-saved">
                <summary>{t("查看已保存内容（{count}）", { count: task.saved })}</summary>
                <SavedResults ids={task.results} />
              </details>
            )}
            {task.status === "unconfirmed" && (
              <Button size="sm" variant="ghost" onClick={() => ai.setManager("history")}>{t("查看历史对话")}</Button>
            )}
            {task.conversations.map((id, i) => !task.steps.some((s) => s.conversation_id === id) && (
              <ConversationButton key={id} id={id} onOpen={onOpen}
                label={task.conversations.length > 1 ? t("助手记录 {index}", { index: i + 1 }) : undefined} />
            ))}
            <Link href={task.origin} className="operation-origin" onClick={onOpen}>
              {t("返回原页面")}<ArrowUpRight size={14} />
            </Link>
          </div>
        </div>
      )}
    </details>
  );
}
