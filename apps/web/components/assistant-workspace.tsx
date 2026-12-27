"use client";
import { modules as digestModules } from "@/lib/activity-digest";
import { ChangeSummary } from "./milestone-workspace";
import { actions as msActions } from "@/lib/milestone";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AssistantAnswer, Markdown } from "./markdown";
import { ScheduleText } from "./schedule-editor";
import { civilDay, validCivilDay } from "../lib/calendar";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  CalendarClock,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleMinus,
  Plug,
  CheckCheck,
  ListChecks,
  Loader2,
  MessageSquare,
  Plus,
  Settings2,
  Square,
  X,
  History,
  FileText,
  ShieldCheck,
  Sparkles,
  ScanSearch,
  ArrowRight,
  Zap,
  Globe,
} from "lucide-react";
import {
  AssistantHistory,
  AssistantTools,
  type AssistantToolsPage,
} from "./assistant-manager";
import { AssistantShare, SharedAssistantConversation } from "./assistant-share";
import { useAssistant } from "./assistant-provider";
import { useAuth } from "./auth-gate";
import { useI18n } from "./i18n-provider";
import { Button } from "./ui/button";
import { ActionMenu } from "./ui/action-menu";
import { SelectMenu } from "./ui/select-menu";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "./ui/dialog";
import {
  chatFailureMessage,
  pendingContextTask,
  chatErrorLabel,
  safeAssistantLink,
  safeWebSourceLink,
  webProviders,
  webConfigLabel,
  templateTitle,
  type AIAction,
  type AIActionDecision,
  type AIApprovalMode,
} from "@/lib/assistant";
import { request } from "@/lib/types";
import { TurnDetails } from "./assistant-run";
import { AssistantOperations, ContextTaskNotice, OperationBadge } from "./assistant-operations";
import { budgetLabel, teamBudget } from "@/lib/assistant-access";
import { BudgetWarning } from "./assistant-budget";
import { publicDemo } from "@/lib/runtime";

function ApprovalModeMenu() {
  const ai = useAssistant();
  const { t } = useI18n();
  const options = [
    {
      value: "ask",
      label: t("按需审批"),
      description: t("沿用已保存的授权，其他变更先预览。"),
    },
    {
      value: "manual",
      label: t("逐次审批"),
      description: t("每项变更都需确认，暂不使用已保存的授权。"),
    },
    {
      value: "auto",
      label: t("自动放过"),
      description: t(
        "本对话可直接新建单次任务、调整单次排期、新建 Context 草稿、创建里程碑和记录单条进展。批量补录等其他变更仍需确认。",
      ),
    },
  ] satisfies { value: AIApprovalMode; label: string; description: string }[];
  const Icon = ai.approvalMode === "auto" ? Zap : ShieldCheck;
  return (
    <div className="ai-approval-mode" data-mode={ai.approvalMode}>
      <Icon size={14} aria-hidden="true" />
      <SelectMenu
        label={t("审批模式")}
        value={ai.approvalMode}
        onChange={(mode) => ai.setApprovalMode(mode as AIApprovalMode)}
        options={options}
        disabled={ai.busy || ai.approvalLocked}
      />
      {ai.approvalLocked && (
        <small>
          {ai.template
            ? t("模板对话需逐次确认")
            : ai.webEnabled || ai.mcpIDs.length
              ? t("使用联网或 MCP 时需逐次确认")
              : t("当前对话需逐次确认")}
        </small>
      )}
    </div>
  );
}

export function AssistantWorkspace({ compact = false }: { compact?: boolean }) {
  const ai = useAssistant(),
    { t: tr } = useI18n();
  const [page, setPage] = useState<AssistantToolsPage | "chat" | "operations">(
    "chat",
  );
  const navigation = [
    { id: "operations", label: "运行任务", Icon: Activity },
    { id: "templates", label: "任务模板", Icon: ListChecks },
    { id: "jobs", label: "定时任务", Icon: CalendarClock },
    { id: "mcp", label: "MCP 连接", Icon: Plug },
  ] as const;
  const [shareID, setShareID] = useState("");
  const [mcpReturn, setMCPReturn] = useState("");
  const router = useRouter();
  const query = useSearchParams().toString();
  useEffect(() => {
    if (compact || publicDemo) return;
    const params = new URLSearchParams(query);
    if (!params.has("mcp_oauth")) {
      setShareID(params.get("share") || "");
      return;
    }
    // Let the shared filters finish restoring the URL before consuming this
    // one-shot callback, or their outstanding replace can restore the result.
    if (!params.has("filters")) return;
    const result = params.get("mcp_oauth");
    if (result && ["connected", "failed", "cancelled"].includes(result)) {
      setMCPReturn(result);
      setPage("mcp");
    }
    params.delete("mcp_oauth");
    router.replace(`/assistant?${params}`, { scroll: false });
  }, [compact, query, router]);
  useEffect(() => {
    if (page !== "mcp" && mcpReturn) setMCPReturn("");
  }, [page, mcpReturn]);
  if (shareID && !compact) return <SharedAssistantConversation id={shareID} />;
  if (compact) return <AssistantChat compact />;
  return (
    <div className="ai-full-layout">
      <aside className="ai-history-sidebar" aria-label={tr("历史对话")}>
        <Button
          className="ai-sidebar-new-chat"
          variant="outline"
          disabled={ai.busy}
          onClick={() => {
            ai.newConversation();
            setPage("chat");
          }}
        >
          <Plus size={14} />
          {tr("新对话")}
        </Button>
        <nav className="ai-sidebar-navigation" aria-label={tr("助手功能")}>
          {navigation.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              disabled={ai.busy && id !== "operations"}
              aria-current={page === id ? "page" : undefined}
              onClick={() => setPage(id)}
            >
              <Icon size={15} />
              {tr(label)}
              {id === "operations" && <OperationBadge />}
            </button>
          ))}
        </nav>
        <div className="ai-history-sidebar-header">
          <strong>{tr("所有会话")}</strong>
        </div>
        <AssistantHistory
          inline
          highlightCurrent={page === "chat"}
          onClose={() => setPage("chat")}
        />
        <Link
          href="/settings/?tab=ai&scope=personal"
          className="ai-sidebar-settings"
        >
          <Settings2 size={14} />
          {tr("AI 设置")}
        </Link>
      </aside>
      {page === "chat" ? (
        <AssistantChat />
      ) : (
        <section
          className="ai-tools-page"
          aria-label={tr(navigation.find((item) => item.id === page)!.label)}
        >
          <header>
            <h2>{tr(navigation.find((item) => item.id === page)!.label)}</h2>
            <Button size="sm" variant="ghost" onClick={() => setPage("chat")}>
              {tr("返回对话")}
            </Button>
          </header>
          {page === "operations" ? (
            <AssistantOperations onOpen={() => setPage("chat")} />
          ) : (
            <AssistantTools
              key={page}
              page={page}
              mcpReturn={mcpReturn}
              onClose={() => setPage("chat")}
            />
          )}
        </section>
      )}
    </div>
  );
}
const reviewPrompts = [
  { title: "展开细节", Icon: ScanSearch, prompt: "请从当前来源开始核对这张卡片，展开关键细节，给出原始依据，并标明仍待核实的内容。" },
  { title: "重新总结", Icon: FileText, prompt: "请重新查看这张卡片的来源和后续变化，用最新事实简要总结进展、风险和缺口，标明哪些结论有变化。" },
  { title: "布置任务", Icon: ListChecks, prompt: "请核对这张卡片关联的项目和已有任务，复用已有任务，为缺少的工作准备 Todo 草稿并列出验收标准。负责人或时间不明确时先问我。" },
  { title: "推进下一步", Icon: ArrowRight, prompt: "请核对这张卡片里的任务、排期和最近进展，按优先级给出下一步，指出阻塞和需要我决定的事项。" },
];

function AssistantChat({ compact = false }: { compact?: boolean }) {
  const ai = useAssistant(),
    auth = useAuth(),
    { t: tr } = useI18n();
  const { input, setInput, digestChat } = ai;
  const card = digestChat?.card;
  const source = digestChat?.source;
  const [switchTo, setSwitchTo] = useState<string | null>(null),
    [reset, setReset] = useState(false);
  const messages = useRef<HTMLDivElement>(null);
  const lastDraft = useRef<HTMLElement | null>(null);
  const [readingHistory, setReadingHistory] = useState(false);
  const awaiting = ai.turns.reduce((count, turn) =>
    count + (turn.actions?.filter((action) => action.state === "pending").length || 0), 0);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const config = ai.configs.find((c) => c.id === ai.configID);
  const exhausted = teamBudget(config)?.exhausted;
  const contextTask = ai.current && !ai.busy && !ai.pending && !ai.turns.length &&
    pendingContextTask(ai.current) ? ai.current : null;
  const sourceChanged =
    !!ai.current?.config_snapshot?.revision &&
    ai.current.config_snapshot.revision !== config?.revision;
  const enabled =
    ai.configured &&
    !!config?.verified_at &&
    !ai.current?.archived_at &&
    !sourceChanged;
  function latest() {
    const pane = messages.current;
    if (pane) pane.scrollTop = pane.scrollHeight;
    setReadingHistory(false);
  }
  function nextDraft() {
    const pane = messages.current;
    if (!pane) return;
    const drafts = Array.from(pane.querySelectorAll<HTMLElement>('.ai-action-card[data-state="pending"]'));
    const top = pane.getBoundingClientRect().top + 14;
    const previous = lastDraft.current;
    const previousIndex = previous ? drafts.indexOf(previous) : -1;
    const previousBounds = previous?.getBoundingClientRect();
    const next = previousIndex >= 0 && previousBounds && previousBounds.bottom > top && previousBounds.top < pane.getBoundingClientRect().bottom
      ? drafts[(previousIndex + 1) % drafts.length]
      : drafts.find((draft) => draft.getBoundingClientRect().top > top) || drafts[0];
    if (!next) return;
    lastDraft.current = next;
    next.focus({ preventScroll: true });
    pane.scrollBy({
      top: next.getBoundingClientRect().top - top + 2,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  }
  // Keep streaming in view unless the reader has gone back to inspect a turn.
  useEffect(() => {
    lastDraft.current = null;
    latest();
  }, [ai.current?.id]);
  useEffect(() => {
    const pane = messages.current;
    if (!pane || readingHistory) return;
    // The composer can grow while typing, including when the soft keyboard opens.
    const resize = new ResizeObserver(() => {
      if (!pane.querySelector(".ai-pending .ai-trace[open]")) pane.scrollTop = pane.scrollHeight;
    });
    resize.observe(pane);
    return () => resize.disconnect();
  }, [readingHistory]);
  useEffect(() => {
    if (readingHistory || (ai.busy && messages.current?.querySelector(".ai-pending .ai-trace[open]"))) return;
    latest();
  }, [ai.turns.length, ai.busy, ai.streamed, readingHistory]);
  const reviewChoices = card && enabled && !ai.busy && (
    <div className="ai-review-choices">
      {reviewPrompts.map(({title, Icon, prompt}) => (
        <button type="button" key={title} onClick={() => {
          const replace = !input.trim() || reviewPrompts.some((p) => tr(p.prompt) === input);
          const next = replace ? tr(prompt) : input.trimEnd() + "\n" + tr(prompt);
          if (next.length <= 2000) setInput(next);
          textarea.current?.focus();
        }}>
          <Icon size={15} />{tr(title)}
        </button>
      ))}
    </div>
  );
  const prompts = [
    {
      title: "查看项目进度",
      caption: "任务、进展与阻塞",
      Icon: ListChecks,
      prompt:
        "查看当前项目的进度，汇总任务、最近进展和阻塞，并给出来源链接。没有选中项目时先让我选择。",
    },
    {
      title: "安排任务时间",
      caption: "预览后确认排期",
      Icon: CalendarClock,
      prompt:
        "帮我安排当前项目的任务时间。先读取任务和已有排期，询问我希望安排的日期，再准备变更草稿。",
    },
    {
      title: "整理交付简报",
      caption: "从实际交付生成草稿",
      Icon: FileText,
      prompt:
        "根据当前项目已完成任务和近期进度，整理一份交付简报草稿并关联任务，先让我检查，不直接发布。",
    },
  ];
  return (
    <section
      className={`ai-workspace${compact ? " ai-compact" : ""}`}
      aria-label={tr("AI 助手对话")}
    >
      <div className="ai-chat-toolbar">
        <div className="ai-model-choice">
          <SelectMenu
            label={tr("AI 配置与模型")}
            value={ai.configID}
            onOpen={() => { if (ai.ready && !publicDemo) void ai.refresh(true); }}
            disabled={ai.busy}
            options={
              ai.configs.length
                ? ai.configs.map((c) => ({
                    value: c.id,
                    description: budgetLabel(c, tr),
                    label: `${tr(c.scope === "team" ? "团队共用" : "个人")} · ${c.name} · ${c.model}${c.verified_at ? "" : ` · ${tr("待验证")}`}`,
                  }))
                : [{ value: "", label: tr("配置 AI 服务") }]
            }
            onChange={(v) => {
              if (!v) {
                ai.openSettings("personal");
                return;
              }
              if (ai.turns.length) setSwitchTo(v);
              else ai.setConfig(v);
            }}
          />
          <Button
            size="icon"
            variant="ghost"
            aria-label={tr("AI 设置")}
            onClick={() => ai.openSettings(config?.scope || "personal")}
          >
            <Settings2 size={16} />
          </Button>
        </div>
        <div className="ai-toolbar-end">
          {ai.current && !ai.busy && ai.turns.length > 0 && (
            <AssistantShare
              key={ai.current.id}
              conversation={ai.current}
              turns={ai.turns}
            />
          )}
          {!publicDemo && (
            <button
              type="button"
              className="ai-web-toggle"
              aria-pressed={ai.webEnabled}
              disabled={ai.busy}
              title={tr("搜索词和网址发送至所选联网服务，费用由对应密钥承担")}
              onClick={() => {
                if (
                  !ai.webConfigs.some(
                    (c) => c.id === ai.webConfigID && c.verified_at,
                  )
                ) {
                  ai.openWebSettings("personal");
                  return;
                }
                ai.setWebEnabled(!ai.webEnabled);
              }}
            >
              <Globe size={13} />
              {tr("联网")}
            </button>
          )}

          {!publicDemo && ai.webEnabled && (
            <SelectMenu
              label={tr("联网配置")}
              value={ai.webConfigID}
              onChange={(v) => {
                ai.setWebConfig(v);
                ai.setWebEnabled(true);
              }}
              options={ai.webConfigs
                .filter((c) => c.verified_at)
                .map((c) => ({
                  value: c.id,
                  label: `${tr(c.scope === "team" ? "团队共用" : "个人")} · ${webConfigLabel(c)}`,
                }))}
            />
          )}
          {!publicDemo && (
            <button
              className="ai-stream-toggle"
              type="button"
              aria-pressed={ai.streaming}
              disabled={ai.busy}
              onClick={() => ai.setStreaming(!ai.streaming)}
            >
              {tr("流式")}
            </button>
          )}
          <Button
            size="icon"
            variant="ghost"
            disabled={ai.busy}
            className={compact ? undefined : "ai-history-mobile"}
            aria-label={tr("任务与工具")}
            onClick={() => ai.setManager("templates")}
          >
            <ListChecks size={16} />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className={`ai-operations-toggle${compact ? "" : " ai-history-mobile"}`}
            title={tr("运行任务")}
            onClick={() => ai.setManager("operations")}
          >
            <Activity size={15} />
            <span className="ai-operations-label">{tr("运行任务")}</span>
            <OperationBadge />
          </Button>
          <span className="ai-team-name">
            {auth.me?.teams.find((t) => t.id === auth.me?.current_team)?.name ||
              (publicDemo ? tr("演示团队") : "")}
          </span>
          <Button
            size="icon"
            variant="ghost"
            disabled={ai.busy}
            className={compact ? undefined : "ai-history-mobile"}
            aria-label={tr("历史对话")}
            onClick={() => ai.setManager("history")}
          >
            <History size={16} />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            disabled={ai.busy}
            className={compact ? undefined : "ai-history-mobile"}
            aria-label={tr("新对话")}
            onClick={() => {
              if (ai.turns.length) setReset(true);
              else ai.newConversation();
            }}
          >
            <Plus size={17} />
          </Button>
        </div>
      </div>
      {config && exhausted && <BudgetWarning config={config} />}
      {ai.template && (
        <div className="ai-template-chip">
          {templateTitle(ai.template, tr)} · v{ai.template.version}
          <button
            type="button"
            disabled={ai.busy}
            onClick={() => ai.setTemplate(null)}
            aria-label={tr("清除模板")}
          >
            <X size={12} />
          </button>
        </div>
      )}
      {ai.current?.config_snapshot?.model && (
        <small className="ai-model-snapshot">
          {ai.current.config_snapshot.provider} ·{" "}
          {ai.current.config_snapshot.model}
        </small>
      )}
      {sourceChanged && (
        <small className="ai-model-snapshot">
          {tr("AI 配置已变化，请开始新对话")}
        </small>
      )}
      {ai.current?.archived_at && (
        <small className="ai-model-snapshot">
          {tr("会话已归档，取消归档后继续。")}
        </small>
      )}
      {card && (
        <div className="ai-review-reference">
          <Sparkles size={15} />
          <span title={[card.title, source?.title].filter(Boolean).join(" · ")}>
            {tr("AI 总结")} · {tr(digestModules[card.module])}
            {ai.turns.length || ai.pending ? " · " + card.title : ""}
          </span>
          <button type="button" disabled={ai.busy} onClick={ai.detachDigest} title={tr("移除总结卡片")} aria-label={tr("移除总结卡片")}>
            <X size={14} />
          </button>
        </div>
      )}
      <div className="ai-messages" ref={messages} onScroll={({ currentTarget }) => {
        setReadingHistory(currentTarget.scrollHeight - currentTarget.clientHeight - currentTarget.scrollTop > 36);
      }}>
        {contextTask && <ContextTaskNotice key={contextTask.id} conversation={contextTask} />}
        {!ai.turns.length && !ai.busy && !ai.pending && !contextTask && (
          <div className="ai-welcome">
            {card ? (
              <div className="ai-review-intro">
                <h2>{card.title}</h2>
                <p>{card.summary}</p>
                {source && (
                  <small>
                    {tr("来源 {index}/{count}", {
                      index: card.sources.findIndex((item) => item.id === source.id) + 1,
                      count: card.sources.length,
                    })}
                    {" · "}{source.kind === "data" ? tr("查看数据统计") : source.kind === "assistant" ? tr("查看 AI 助手") : source.title}
                  </small>
                )}
              </div>
            ) : (
              <>
                <div className="ai-welcome-mark"><MessageSquare size={25} /></div>
                <h2>{tr("一起推进工作")}</h2>
                <p>{tr("查进度、排时间、整理交付。")}</p>
              </>
            )}
            {!ai.ready ? (
              <Loader2 className="animate-spin" size={18} />
            ) : !enabled ? (
              <div className="ai-connect">
                <p>
                  {tr(
                    ai.configs.length
                      ? "选择已验证的配置，或先验证现有配置。"
                      : "团队尚未提供共用配置，先接入你的 AI 服务。",
                  )}
                </p>
                <Button
                  size="sm"
                  onClick={() => ai.openSettings(config?.scope || "personal")}
                >
                  <Settings2 size={15} />
                  {tr(ai.configs.length ? "管理 AI 配置" : "配置个人 AI 服务")}
                </Button>
              </div>
            ) : card ? reviewChoices : (
              <div className="ai-quick-tasks">
                {prompts.map(({ title, caption, Icon, prompt }) => (
                  <button
                    type="button"
                    key={title}
                    onClick={() => {
                      setInput(tr(prompt));
                      textarea.current?.focus();
                    }}
                  >
                    <Icon size={19} />
                    <strong>{tr(title)}</strong>
                    <span>{tr(caption)}</span>
                    <ArrowUpRight className="ai-prompt-arrow" size={15} aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}
            {publicDemo && (
              <small className="ai-demo-note">
                {tr("合成对话演示 · 不连接真实模型")}
              </small>
            )}
          </div>
        )}
        {ai.turns.map((turn, index) => (
          <div className="ai-turn" key={turn.request_id}>
            {turn.previous && (
              <>
                <div className="ai-user-message">{turn.previous.message}</div>
                <div className="ai-assistant-message">
                  <small>
                    {tr(
                      chatErrorLabel(
                        chatFailureMessage(turn.previous.failure?.code),
                      ),
                    )}
                  </small>
                  <TurnDetails number={index + 1} events={turn.previous.failure?.run} failure={turn.previous.failure?.code} />
                </div>
              </>
            )}
            <div className="ai-user-message">{turn.user}</div>
            <div className="ai-assistant-message">
              <span className="ai-speaker"><Sparkles size={14} aria-hidden="true" />CoFlow</span>
              <AssistantAnswer>{turn.reply}</AssistantAnswer>
              {turn.links?.length > 0 && (
                <div className="ai-sources">
                  {turn.links
                    .filter((l) => safeAssistantLink(l.url))
                    .slice(0, 8)
                    .map((l) => (
                      <Link
                        href={l.url}
                        key={l.url}
                        onClick={() => compact && ai.setPanel(false)}
                      >
                        <ArrowUpRight size={13} />
                        <span>{l.title}</span>
                      </Link>
                    ))}
                </div>
              )}
              {turn.web_sources?.length ? (
                <div className="ai-sources" aria-label={tr("网页来源")}>
                  {turn.web_sources
                    .filter((l) => safeWebSourceLink(l.url))
                    .slice(0, 10)
                    .map((l) => (
                      <a
                        key={l.url}
                        href={l.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <Globe size={13} />
                        <span>{l.title || l.url}</span>
                      </a>
                    ))}
                </div>
              ) : null}
              {turn.web_enabled && (
                <small className="muted">
                  {turn.web_provider &&
                    `${webProviders.find((p) => p.id === turn.web_provider)?.name || turn.web_provider} · `}
                  {tr("联网请求：{0}", { 0: turn.web_requests ?? 0 })}
                </small>
              )}
              <TurnDetails
                number={index + 1}
                turn={turn}
                diagnose={enabled && !exhausted && !ai.busy && !ai.pending && auth.mode === "team" && !publicDemo && !turn.diagnose_turn
                  ? (message) => void ai.diagnose(index + 1, message)
                  : undefined}
              />
              {turn.actions?.map((action) => (
                <ActionCard key={action.id} action={action} compact={compact} />
              ))}
            </div>
          </div>
        ))}
        {ai.pending && (
          <div className="ai-turn ai-pending">
            <div className="ai-user-message">{ai.pending}</div>
            <TurnDetails key={ai.pending} number={ai.turns.length + 1} events={ai.events} running={ai.busy} failure={ai.failureCode} />
            {ai.busy && ai.streamed && (
              <AssistantAnswer mode="stream">{ai.streamed}</AssistantAnswer>
            )}
            {ai.busy && (
              <p role="status" className="ai-thinking">
                <Loader2 className="animate-spin" size={15} />
                {ai.progress
                  ? tr(
                      {
                        queued: "已排队，等待执行…",
                        stopping: "正在暂停…",
                        usage: "正在核对工具结果…",
                        memory: "正在整理前面的资料…",
                        review: "发现 {count} 个日期未纳入草稿",
                        continue: "正在接续上段回复…",
                        tool: "正在核对工具结果…",
                        skipped: "正在汇总已查到的信息…",
                        compact: "输出被截断，正在精简生成…",
                        model: "等待模型回复 · 第 {count} 轮",
                        tools: "正在处理 {count} 个工具请求…",
                        retry: "模型暂时不可用，正在第 {count} 次重试…",
                        summary: "正在汇总已查到的信息…",
                        recover: "连接中断，正在核对已保存的回复…",
                      }[ai.progress.phase],
                      { count: ai.progress.count },
                    )
                  : tr("正在查询并整理…")}
              </p>
            )}
          </div>
        )}
        {ai.error && (
          <div className="ai-error">
            <p role="alert" className="error-text">
              {tr(chatErrorLabel(ai.error))}
            </p>
            {ai.pending && !ai.busy && !exhausted && (ai.retryModeChanged ? (
              <small>{tr("重试需切回原审批模式，也可以发送新请求。")}</small>
            ) : (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void ai.retryPending()}
              >
                {tr("重试")}
              </Button>
            ))}
          </div>
        )}
        {ai.turns.length > 0 && !ai.pending && reviewChoices}
      </div>
      <form
        className="ai-composer"
        onSubmit={(e) => {
          e.preventDefault();
          if (!input.trim() || ai.busy || exhausted) return;
          const v = input;
          latest();
          setInput("");
          void ai.send(v);
        }}
      >
        <textarea
          ref={textarea}
          aria-label={tr("向 AI 助手提问")}
          placeholder={tr(
            !enabled ? "接入 AI 服务后开始对话" : card ? "围绕这张卡片继续提问…" : "告诉我你想推进什么…",
          )}
          value={input}
          disabled={!enabled}
          maxLength={2000}
          rows={card ? 3 : 2}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              if (input.trim() && !ai.busy && !exhausted) {
                const v = input;
                latest();
                setInput("");
                void ai.send(v);
              }
            }
          }}
        />
        <div className="ai-composer-footer">
          <ApprovalModeMenu />
          <div className="ai-turn-navigation">
            {input.length >= 1800 && <small>{input.length}/2000</small>}
            {awaiting > 0 && (
              <button type="button" onClick={nextDraft}
                aria-label={tr("定位待确认操作，共 {count} 项", { count: awaiting })}
                title={tr("定位待确认操作，共 {count} 项", { count: awaiting })}>
                <CircleDashed size={15} aria-hidden="true" />
                <span>{tr("待确认")}</span>{awaiting}
              </button>
            )}
            {readingHistory && (
              <button type="button" onClick={latest} aria-label={tr("回到最新消息")} title={tr("回到最新消息")}>
                <ArrowDown size={16} />
              </button>
            )}
          </div>
          {ai.busy ? (
            <Button
              size="icon"
              variant="outline"
              type="button"
              aria-label={tr("停止生成")}
              onClick={ai.cancel}
            >
              <Square size={14} />
            </Button>
          ) : (
            <Button
              size="icon"
              disabled={!enabled || exhausted || !input.trim()}
              aria-label={tr("发送")}
            >
              <ArrowUp size={18} />
            </Button>
          )}
        </div>
      </form>
      {(switchTo !== null || reset) && (
        <Dialog
          open
          onOpenChange={(v) => {
            if (!v) {
              setSwitchTo(null);
              setReset(false);
            }
          }}
        >
          <DialogContent className="ai-confirm-dialog">
            <DialogTitle>
              {tr(switchTo !== null ? "切换 AI 配置？" : "开始新对话？")}
            </DialogTitle>
            <DialogDescription>
              {tr(
                switchTo !== null
                  ? "新对话将使用所选服务商；原对话仍保留在历史中，不自动转发。"
                  : "当前对话会保留在历史中。",
              )}
            </DialogDescription>
            <div className="ai-form-actions">
              <Button
                variant="outline"
                onClick={() => {
                  setSwitchTo(null);
                  setReset(false);
                }}
              >
                {tr("取消")}
              </Button>
              <Button
                onClick={() => {
                  if (switchTo !== null) ai.setConfig(switchTo);
                  else ai.newConversation();
                  setInput("");
                  setSwitchTo(null);
                  setReset(false);
                }}
              >
                {tr("确认")}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
function ActionCard({
  action,
  compact,
}: {
  action: AIAction;
  compact: boolean;
}) {
  const ai = useAssistant(),
    { t: tr, date, timeZone } = useI18n();
  const [busy, setBusy] = useState(false),
    [edit, setEdit] = useState(false),
    [title, setTitle] = useState(action.payload.title || action.title),
    [body, setBody] = useState(action.payload.body || ""),
    [error, setError] = useState("");
  const { mode } = useAuth();
  const canRemember = !action.payload.repeat_dates?.length &&
    mode === "team" &&
    ((action.kind === "propose_todo" && !!action.payload.project_id) ||
      (action.kind === "propose_schedule" && !!action.payload.todo_id) ||
      (action.kind === "propose_context" &&
        !action.payload.context_id &&
        !!action.payload.knowledge?.project_id));
  async function decide(decision: AIActionDecision) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await ai.act(action, decision);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const schedule = action.payload.schedule;
  const day =
    schedule?.kind === "date-range"
      ? schedule.start_date
      : schedule?.start_at && civilDay(schedule.start_at, timeZone);
  const calendar =
    action.kind === "propose_schedule" && day && validCivilDay(day)
      ? `/calendar?${new URLSearchParams({
          mode: "schedule",
          date: day,
          filters: "1",
          project: action.payload.project_id || "",
        })}`
      : "";
  const labels: Record<string, string> = {
    propose_milestone: msActions[action.payload.milestone?.action||""]||"Milestone",
    propose_context: "记录到 Context",
    propose_todo: "新建任务",
    propose_schedule: "调整排期",
    propose_report: "发布简报",
    propose_task_change: "推进任务",
  };
  const target = action.result?.id
    ? action.kind==="propose_milestone"?"/milestone?filters=1&id="+action.result.id:action.kind === "propose_context"
      ? `/context?context=${action.result.id}`
      : action.kind === "propose_report"
        ? `/?report=${action.result.id}`
        : `/todo?todo=${action.result.id}`
    : "";
  const failedTask =
    action.state === "failed" &&
    action.kind === "propose_task_change" &&
    action.payload.todo_id
      ? `/todo?todo=${encodeURIComponent(action.payload.todo_id)}`
      : "";
  const StateIcon = { pending: CircleDashed, done: CircleCheck, cancelled: CircleMinus, failed: CircleAlert }[action.state];
  return (
    <div className="ai-action-card" data-state={action.state} tabIndex={-1}>
      <div className="ai-action-heading">
        <span>{tr(labels[action.kind] || "变更草稿")}</span>
        <small>
          <StateIcon size={14} aria-hidden="true" />
          {tr(
            {
              pending: "待确认",
              done:
                action.result?.approval_mode === "saved"
                  ? "已按授权自动执行"
                  : action.result?.approval_mode === "auto"
                    ? "已自动执行"
                    : "已执行",
              cancelled: "已取消",
              failed: "执行失败",
            }[action.state],
          )}
        </small>
      </div>
      {edit ? (
        <>
          <input
            aria-label={tr("草稿标题")}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={100}
          />
          <textarea
            aria-label={tr("草稿内容")}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={7}
            maxLength={10000}
          />
          <div className="ai-form-actions">
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => setEdit(false)}
            >
              {tr("取消")}
            </Button>
            <Button
              size="sm"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await ai.saveDraft(action, title, body);
                  setEdit(false);
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {tr("保存草稿")}
            </Button>
          </div>
        </>
      ) : (
        <>
          <strong>{action.title}</strong>
          {action.payload.milestone && (
            <ChangeSummary
              change={action.payload.milestone}
              recorded={action.result?.recorded_count}
              reports={action.payload.collected_reports}
              linked={action.result?.linked_count}
            />
          )}
          {!!action.payload.uncovered_dates?.length && (
            <p className="error-text ai-missing-dates" role="alert">
              {tr("以下日期仅出现在回答中，未包含在本次记录里")}
              <span>{action.payload.uncovered_dates.map(day => <time key={day} dateTime={day}>{day}</time>)}</span>
            </p>
          )}
          <small className="ai-action-context">
            {action.payload.project_name || tr("未归属")}
            {action.kind !== "propose_task_change" && action.payload.column_name
              ? ` · ${action.payload.column_name}`
              : ""}
          </small>
          {action.payload.knowledge && (
            <div>
              {action.payload.knowledge.title !== action.title && (
                <p>{action.payload.knowledge.title}</p>
              )}
              <Markdown title={action.payload.knowledge.title} preview>
                {action.payload.knowledge.body}
              </Markdown>
              <details>
                <summary>{tr("查看 Markdown 原文")}</summary>
                <pre className="ai-draft-body">
                  {action.payload.knowledge.body}
                </pre>
              </details>
              <small>{tr("保存为待确认 Context")}</small>
            </div>
          )}
          {action.kind === "propose_task_change" && (
            <p className="ai-draft-body">
              {tr(
                (
                  {
                    move: "移动任务",
                    complete: "完成任务",
                    reopen: "重新打开",
                    assign: "转派任务",
                    comment: "发表评论",
                    "submit-review": "提交验收",
                    "withdraw-review": "撤回验收",
                  } as Record<string, string>
                )[action.payload.change_action || ""] || "推进任务",
              )}
              {["move", "complete", "reopen"].includes(
                action.payload.change_action || "",
              ) &&
                ` · ${action.payload.original_column_name || ""} → ${action.payload.column_name || ""}`}
              {action.payload.change_action === "assign" &&
                ` · ${action.payload.original_assignee_name || tr("未分配")} → ${action.payload.assignee_name || tr("未分配")}`}
            </p>
          )}
          {action.kind === "propose_schedule" &&
            action.payload.original_schedule && (
              <p className="muted ai-original-schedule">
                {tr("原排期")} ·{" "}
                <ScheduleText value={action.payload.original_schedule} />
              </p>
            )}
          {action.payload.body && (
            <p className="ai-draft-body">{action.payload.body}</p>
          )}
          {action.payload.repeat_dates?.length ? <details className="repeat-preview">
            <summary>{tr("周期任务")} · {action.payload.repeat_dates.length} · {action.payload.repeat_dates[0]} — {action.payload.repeat_dates.at(-1)}</summary>
            <div>{action.payload.repeat_dates.map(d=><time key={d}>{d}</time>)}</div>
          </details>:null}
          {schedule && (
            <p className="ai-schedule-range">
              <ScheduleText value={schedule} />
            </p>
          )}
          {action.state === "pending" && (
            <div className="ai-action-buttons">
              {action.kind === "propose_report" && (
                <Button size="sm" variant="ghost" onClick={() => setEdit(true)}>
                  {tr("编辑草稿")}
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => void decide("cancel")}
              >
                {tr("取消")}
              </Button>
              <Button
                size="sm"
                disabled={busy}
                onClick={() => void decide("confirm")}
              >
                {busy ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <CheckCheck size={14} />
                )}{" "}
                {tr("仅本次允许")}
              </Button>
              {canRemember && (
                <ActionMenu
                  className="ai-approval-options"
                  label={tr("更多批准选项")}
                >
                  <button
                    type="button"
                    role="menuitem"
                    disabled={busy}
                    onClick={() => void decide("allow-session")}
                  >
                    {tr("本会话允许")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={busy}
                    onClick={() => void decide("always-allow")}
                  >
                    {tr("始终允许")}
                  </button>
                  <p className="muted">
                    {tr(
                      "仅允许同一项目或任务的同类操作。始终允许适用于当前空间内的后续对话，可在个人 AI 设定撤销。",
                    )}
                  </p>
                </ActionMenu>
              )}
            </div>
          )}
          {action.decided_at && <small>{date(action.decided_at)}</small>}
          {action.available === false && <small>{tr("原对象已不可用")}</small>}
          {action.state === "done" &&
            action.available !== false &&
            safeAssistantLink(target) && (
              <div className="flex flex-wrap gap-x-4">
                <Link
                  className="ai-action-result"
                  href={target}
                  onClick={() => compact && ai.setPanel(false)}
                >
                  {tr("查看结果")}
                  <ArrowUpRight size={14} />
                </Link>
                {calendar && (
                  <Link
                    className="ai-action-result"
                    href={calendar}
                    onClick={() => compact && ai.setPanel(false)}
                  >
                    {tr("在日历中查看")}
                    <ArrowUpRight size={14} />
                  </Link>
                )}
              </div>
            )}
          {failedTask && action.retryable ? (
            <p className="muted">
              {tr("同一回复中的其他操作更新了看板。此任务未变，可重新确认。")}
            </p>
          ) : action.result?.error ? (
            <p className="error-text">{tr(action.result.error)}</p>
          ) : null}
          {failedTask && safeAssistantLink(failedTask) && (
            <div className="flex flex-wrap items-baseline gap-x-4">
              <Link
                className="ai-action-result"
                href={failedTask}
                onClick={() => compact && ai.setPanel(false)}
              >
                {tr("打开任务")}
                <ArrowUpRight size={14} />
              </Link>
              {action.retryable && (
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => void decide("retry")}
                >
                  {busy ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <CheckCheck size={14} />
                  )}
                  {tr("重新确认并执行")}
                </Button>
              )}
            </div>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="error-text">
          {tr(error)}
        </p>
      )}
    </div>
  );
}
export function AssistantPanel() {
  const ai = useAssistant(),
    { t: tr } = useI18n();
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!ai.panel) return;
    close.current?.focus();
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") ai.setPanel(false);
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [ai.panel]);
  if (!ai.panel) return null;
  return (
    <aside
      id="ai-assistant-panel"
      className="ai-side-panel"
      aria-label={tr("AI 助手面板")}
    >
      <header>
        <strong>{tr("AI 助手")}</strong>
        <div>
          <Link
            href="/assistant"
            aria-label={tr("展开助手")}
            onClick={() => ai.setPanel(false)}
          >
            <ArrowUpRight size={17} />
          </Link>
          <Button
            ref={close}
            size="icon"
            variant="ghost"
            aria-label={tr("关闭助手")}
            onClick={() => ai.setPanel(false)}
          >
            <X size={17} />
          </Button>
        </div>
      </header>
      <AssistantWorkspace compact />
    </aside>
  );
}
export function AssistantTrigger() {
  const ai = useAssistant(),
    { t: tr } = useI18n();
  if (ai.panel) return null;
  const count = ai.unreadFailures.length;
  const label = count
    ? tr("打开 AI 助手") + " · " + tr("未读失败任务 {count} 项", { count })
    : tr("打开 AI 助手");
  return (
    <Button
      className="ai-edge-trigger"
      variant="outline"
      onClick={() => ai.setPanel(true)}
      aria-label={label}
      title={label}
      aria-controls="ai-assistant-panel"
      aria-expanded={false}
    >
      <MessageSquare size={16} />
      <span>{tr("AI 助手")}</span>
      <OperationBadge />
    </Button>
  );
}
