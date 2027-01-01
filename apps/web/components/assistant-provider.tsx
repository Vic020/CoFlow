"use client";
import { digestChatContext, type DigestChat } from "@/lib/activity-digest";
import { chatFailureMessage, pendingContextTask, type MilestoneScope } from "@/lib/assistant";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useCallback,
  type ReactNode,
} from "react";
import { usePathname, useSearchParams, useRouter } from "next/navigation";
import { useAuth } from "./auth-gate";
import { useI18n } from "./i18n-provider";
import {
  activeTask,
  compareTaskTimes,
  taskPath,
  watchTask,
  type AssistantTask,
} from "@/lib/assistant-tasks";
import { invalidateReadCache, request } from "@/lib/types";
import {
  receiveAssistantTurn,
  InterruptedReply,
  type ChatProgress,
  type ChatResult,
} from "@/lib/assistant-stream";
import { assistantHeaders } from "@/lib/assistant-access";
import { publicDemo } from "@/lib/runtime";
import {
  defaultAIConfig,
  templateTitle,
  defaultWebConfig,
  type WebConfig,
  type AIConfig,
  type TeamAIBudget,
  type AITurn,
  type AIAction,
  type AIActionDecision,
  type AIApprovalMode,
  type AIConversation,
  type AITemplate,
  type AIPendingRequest,
} from "@/lib/assistant";
import { PersonalAISettings } from "./personal-ai-settings";
import { PersonalProfile } from "./personal-profile";
import { AssistantManager } from "./assistant-manager";

import { OperationProgress, useAIOperations } from "./assistant-operations";

type State = ReturnType<typeof useAIOperations> & {
  progress: ChatProgress | null;
  events: ChatProgress[];
  streamed: string;
  streaming: boolean;
  approvalMode: AIApprovalMode;
  setApprovalMode: (mode: AIApprovalMode) => void;
  approvalLocked: boolean;
  retryModeChanged: boolean;
  webEnabled: boolean;
  webConfigs: WebConfig[];
  webReady: boolean;
  webError: string;
  webConfigured: boolean;
  webConfigID: string;
  setWebConfig: (id: string) => void;
  refreshWeb: () => Promise<void>;
  openWebSettings: (scope: "personal" | "team") => void;
  setWebEnabled: (value: boolean) => void;
  setStreaming: (v: boolean) => void;
  input: string;
  setInput: (s: string) => void;
  current: AIConversation | null;
  template: AITemplate | null;
  parameters: Record<string, string>;
  setTemplate: (t: AITemplate | null, p?: Record<string, string>) => void;
  startTemplate: (t: AITemplate, p: Record<string, string>) => Promise<void>;
  startMilestone: (message: string, scope: MilestoneScope) => void;
  mcpIDs: string[];
  setMCPIDs: (ids: string[]) => void;
  manager: "history" | "templates" | "jobs" | "mcp" | "operations" | null;
  setManager: (s: State["manager"]) => void;
  configs: AIConfig[];
  configured: boolean;
  ready: boolean;
  error: string;
  configID: string;
  setConfig: (id: string) => void;
  turns: AITurn[];
  busy: boolean;
  pending: string;
  panel: boolean;
  setPanel: (open: boolean) => void;
  openPersonalSettings: (tab?: "profile" | "ai" | "web") => void;
  openSettings: (scope: "team" | "personal" | null) => void;
  send: (message: string) => Promise<void>;
  diagnose: (turn: number, message: string) => Promise<void>;
  retryPending: () => Promise<void>;
  failureCode?: string;
  cancel: () => void;
  refresh: (silent?: boolean) => Promise<void>;
  applyTeamBudget: (id: string, budget: TeamAIBudget) => void;
  saveDraft: (action: AIAction, title: string, body: string) => Promise<void>;
  act: (action: AIAction, decision: AIActionDecision) => Promise<void>;
  conversations: AIConversation[];
  openConversation: (id: string) => Promise<boolean>;
  newConversation: () => void;
  digestChat: DigestChat | null;
  openDigestChat: (chat: DigestChat) => void;
  detachDigest: () => void;
};
// Older requests omit approval_mode. External tools and templates already
// required individual confirmation, so they can still be resumed as-is.
function requestApprovalMode(pending: AIPendingRequest): AIApprovalMode {
  if (pending.template_id || pending.web_enabled || pending.mcp_ids?.length)
    return "manual";
  return pending.approval_mode || "ask";
}
const Context = createContext<State | null>(null);
export function useAssistant() {
  const v = useContext(Context);
  if (!v) throw new Error("AssistantProvider missing");
  return v;
}
export function AssistantProvider({ children }: { children: ReactNode }) {
  const auth = useAuth();
  return (
    <AssistantScope
      key={`${auth.mode}:${auth.me?.user.id}:${auth.me?.current_team}`}
    >
      {children}
    </AssistantScope>
  );
}
function AssistantScope({ children }: { children: ReactNode }) {
  const { locale, timeZone, t: tr } = useI18n();
  const auth = useAuth();
  const operations = useAIOperations(
    `${auth.mode}:${auth.me?.user.id}:${auth.me?.current_team}`,
  );
  const router = useRouter();
  const [personalSettings, openPersonalSettings] = useState<
    "profile" | "ai" | "web" | null
  >(null);
  function openSettings(scope: "team" | "personal" | null) {
    if (scope === "team") router.push("/settings/?tab=ai");
    else openPersonalSettings(scope === "personal" ? "ai" : null);
  }
  const pathname = usePathname();
  const params = useSearchParams();
  const [configs, setConfigs] = useState<AIConfig[]>([]),
    [configured, setConfigured] = useState(true),
    [ready, setReady] = useState(false),
    [error, setError] = useState("");
  const [configID, updateConfig] = useState(""),
    [turns, setTurns] = useState<AITurn[]>([]),
    [busy, setBusy] = useState(false),
    [pending, setPending] = useState(""),
    [panel, setPanel] = useState(false),
    [conversations, setConversations] = useState<AIConversation[]>([]);
  const [input, setInput] = useState("");
  const [events, setEvents] = useState<ChatProgress[]>([]);
  const [failureCode, setFailureCode] = useState<string>();
  const [progress, setProgress] = useState<ChatProgress | null>(null);
  const [streamed, setStreamed] = useState(""),
    [streaming, setStreaming] = useState(true);
  const [selectedApproval, updateApproval] = useState<AIApprovalMode>("ask");
  // Shortcuts can start a new chat and send before the next render.
  const approval = useRef<AIApprovalMode>("ask");
  function setApprovalMode(mode: AIApprovalMode) {
    approval.current = mode;
    updateApproval(mode);
  }
  const [webEnabled, setWebEnabled] = useState(false);
  const [webConfigs, setWebConfigs] = useState<WebConfig[]>([]),
    [webConfigID, updateWebConfig] = useState(""),
    [webReady, setWebReady] = useState(false),
    [webConfigured, setWebConfigured] = useState(true),
    [webError, setWebError] = useState("");
  const selectedWeb = useRef("");
  function setWebConfig(value: string) {
    selectedWeb.current = value;
    updateWebConfig(value);
    setWebEnabled(false);
    retry.current = null;
  }
  function openWebSettings(scope: "personal" | "team") {
    if (scope === "team") router.push("/settings/?tab=web");
    else openPersonalSettings("web");
  }

  useEffect(() => setWebEnabled(false), [configID]);
  const drafts = useRef<Record<string, string>>({});
  const [digestChat, updateDigestChat] = useState<DigestChat | null>(null);
  // Other modules can start a new conversation and send in the same event.
  const activeDigest = useRef<DigestChat | null>(null);
  function setDigestChat(chat: DigestChat | null) {
    activeDigest.current = chat;
    updateDigestChat(chat);
  }
  const digestThreads = useRef(new Map<string, string>());
  const opening = useRef(0);
  function draftKey() {
    return id.current || (digestChat ? "digest:" + digestChat.card.id : "");
  }
  const [current, setCurrent] = useState<AIConversation | null>(null);
  const [template, updateTemplate] = useState<AITemplate | null>(null),
    [parameters, setParameters] = useState<Record<string, string>>({}),
    [mcpIDs, setMCPIDs] = useState<string[]>([]),
    [manager, setManager] = useState<State["manager"]>(null);
  function setTemplate(t: AITemplate | null, p: Record<string, string> = {}) {
    if (pathname.replace(/\/$/, "") !== "/assistant") setPanel(true);
    newConversation();
    updateTemplate(t);
    setParameters(p);
  }
  const id = useRef("");
  const selected = useRef("");
  const controller = useRef<AbortController | null>(null);
  const alive = useRef(true);
  const sending = useRef(false);
  const background = auth.mode === "team" && !publicDemo;
  // Never persist automatic approval in storage or the user's saved grants.
  const approvalLocked =
    !background || !!template || webEnabled || mcpIDs.length > 0;
  const approvalMode = approvalLocked ? "manual" : selectedApproval;
  const stopping = useRef(false);
  const remote = useRef("");
  const observed = useRef(false);
  const approvals = useRef(Promise.resolve());
  const retry = useRef<AIPendingRequest | null>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      controller.current?.abort();
    };
  }, []);
  const refreshID = useRef(0);
  const configHeaders = useRef(assistantHeaders(auth.me));
  const refresh = useCallback(async (silent = false) => {
    const generation = ++refreshID.current;
    try {
      const v = await request<{
        items: AIConfig[];
        configured: boolean;
        selected_config_id?: string;
      }>("/assistant/configs", {
        headers: configHeaders.current,
        cache: "no-store",
      });
      if (!alive.current || generation !== refreshID.current) return;
      setConfigs(v.items);
      setConfigured(v.configured);
      if (!selected.current) {
        const next = v.selected_config_id || defaultAIConfig(v.items)?.id || "";
        selected.current = next;
        updateConfig(next);
      }
      setReady(true);
      if (!silent) setError("");
    } catch (e) {
      if (!silent && alive.current && generation === refreshID.current) {
        setError((e as Error).message);
        setReady(true);
      }
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  function applyTeamBudget(id: string, budget: TeamAIBudget) {
    if (!alive.current) return;
    // A read started before this save may still contain the previous limit.
    refreshID.current++;
    setConfigs((items) =>
      items.map((config) =>
        config.id === id && config.scope === "team" &&
        (!config.budget || config.budget.revision < budget.revision)
          ? { ...config, budget }
          : config,
      ),
    );
  }
  const resetAt = Math.min(...configs.map((config) =>
    config.scope === "team" && config.budget?.exhausted
      ? Date.parse(config.budget.resets_at) : Infinity,
  ));
  useEffect(() => {
    if (!background || !Number.isFinite(resetAt) || resetAt <= Date.now()) return;
    // A UTC month can exceed the browser's maximum timeout.
    let timer: number;
    function wait() {
      const delay = resetAt - Date.now() + 1000;
      if (delay <= 0) void refresh(true);
      else timer = window.setTimeout(wait, Math.min(delay, 2147483647));
    }
    wait();
    return () => window.clearTimeout(timer);
  }, [background, refresh, resetAt]);
  const refreshWeb = useCallback(async () => {
    try {
      const v = await request<{ items: WebConfig[]; configured: boolean }>(
        "/assistant/web-configs",
      );
      if (!alive.current) return;
      setWebConfigs(v.items);
      setWebConfigured(v.configured);
      setWebError("");
      if (!selectedWeb.current) {
        const next = defaultWebConfig(v.items)?.id || "";
        selectedWeb.current = next;
        updateWebConfig(next);
      }
    } catch (e) {
      if (alive.current) setWebError((e as Error).message);
    } finally {
      if (alive.current) setWebReady(true);
    }
  }, []);
  useEffect(() => {
    if (pathname.replace(/\/$/, "") === "/assistant") setPanel(false);
  }, [pathname]);
  useEffect(() => {
    if (pathname.replace(/\/$/, "") === "/assistant" || panel || manager) {
      void refresh();
      void refreshWeb();
    }
  }, [pathname, panel, manager, refresh, refreshWeb]);
  function newConversation() {
    if (sending.current) return;
    opening.current++;
    setDigestChat(null);
    setWebEnabled(false);
    setApprovalMode("ask");
    drafts.current[draftKey()] = input;
    setInput(drafts.current[""] || "");
    setCurrent(null);
    updateTemplate(null);
    setParameters({});
    id.current = "";
    setTurns([]);
    setPending("");
    setEvents([]);
    setFailureCode(undefined);
    retry.current = null;
    setError("");
  }
  function openDigestChat(chat: DigestChat) {
    setPanel(true);
    if (sending.current) return;
    observed.current = true;
    opening.current++;
    if (digestChat?.card.id === chat.card.id && !current?.archived_at) {
      setDigestChat(chat);
      return;
    }
    const thread = digestThreads.current.get(chat.card.id);
    if (thread && !(thread === current?.id && current.archived_at)) {
      void openConversation(thread, undefined, chat);
      return;
    }
    newConversation();
    setMCPIDs([]);
    setDigestChat(chat);
    setInput(drafts.current["digest:" + chat.card.id] || "");
  }
  function setConfig(next: string) {
    if (sending.current) return;
    selected.current = next;
    updateConfig(next);
    // Selecting the first verified model must not discard an unsent review.
    if (!digestChat || id.current) newConversation();
    void request("/assistant/preference", {
      method: "PATCH",
      body: JSON.stringify({ config_id: next }),
    }).catch((e) => setError((e as Error).message));
  }
  async function loadConversations() {
    const v = await request<{ items: AIConversation[] }>(
      "/assistant/conversations",
    );
    if (alive.current) setConversations(v.items);
  }
  const showThreads = panel || pathname.replace(/\/$/, "") === "/assistant" ||
    (manager === "operations" && operations.failedChats.length > 0);
  useEffect(() => {
    if (ready && showThreads)
      void loadConversations().catch(() => {});
  }, [ready, showThreads, pathname]);
  useEffect(() => {
    if (!ready || !background || observed.current) return;
    let active = true;
    void request<{ items: AssistantTask[] }>("/assistant/runs", {
      cache: "no-store",
    })
      .then(({ items }) => {
        if (
          !active ||
          sending.current ||
          id.current ||
          input ||
          observed.current
        )
          return;
        observed.current = true;
        const live = items.find(
          (task) => task.kind === "chat" && activeTask(task),
        );
        if (live?.conversation_id)
          void openConversation(live.conversation_id, live);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [ready, background, input]);
  async function openConversation(next: string, live?: AssistantTask, review?: DigestChat) {
    if (sending.current || (live && activeDigest.current)) return false;
    const ticket = ++opening.current;
    setError("");
    try {
      const read = () =>
        request<AIConversation>(
          `/assistant/conversations/${encodeURIComponent(next)}`,
          { cache: "no-store" },
        );
      let c = await read();
      if (ticket !== opening.current || !alive.current || sending.current || (live && id.current)) return false;
      let run = live;
      if (background && !run && !pendingContextTask(c)) {
        const data = await request<{ items: AssistantTask[] }>(
          "/assistant/runs",
          { cache: "no-store" },
        ).catch(() => null);
        run = data?.items.find((v) => v.kind === "chat" && v.conversation_id === next);
      }
      if (
        run &&
        run.status !== "completed" &&
        !c.turns?.some((turn) => turn.request_id === run?.id)
      ) {
        run = await request<AssistantTask>(taskPath(run.id) + "?pending=1", {
          cache: "no-store",
        }).catch(() => undefined);
        if (
          run?.pending &&
          (activeTask(run) ||
            c.unanswered?.request_id === run.id ||
            compareTaskTimes(run.updated_at, c.updated_at) >= 0)
        )
          c.unanswered = run.pending;
      }
      if (ticket !== opening.current || !alive.current || sending.current || (live && id.current)) return false;
      if (
        run?.status === "completed" &&
        !c.turns?.some((turn) => turn.request_id === run?.id)
      ) {
        // The worker may have committed between the two reads.
        c = await read();
        if (ticket !== opening.current || !alive.current || sending.current || (live && id.current)) return false;
      }
      drafts.current[draftKey()] = input;
      setInput(drafts.current[c.id] || "");
      setDigestChat(review || null);
      setCurrent(c);
      setApprovalMode(c.unanswered?.context?.milestone_action ? "manual" : "ask");
      setWebEnabled(c.unanswered?.web_enabled || false);
      if (c.unanswered?.web_config_id) {
        selectedWeb.current = c.unanswered.web_config_id;
        updateWebConfig(c.unanswered.web_config_id);
      }
      const unanswered = pendingContextTask(c) ? undefined : c.unanswered;
      setPending(unanswered?.message || "");
      setEvents(c.last_failure?.run || []);
      setFailureCode(c.last_failure?.code);
      setError(unanswered ? chatFailureMessage(c.last_failure?.code) : "");
      updateTemplate(c.template || null);
      setParameters(c.parameters || {});
      setMCPIDs(c.unanswered?.mcp_ids || []);
      if (!live && pathname.replace(/\/$/, "") !== "/assistant") setPanel(true);
      id.current = c.id;
      selected.current = c.config_id;
      updateConfig(c.config_id);
      setTurns(
        (c.turns ?? []).map((turn) => ({
          ...turn,
          actions: turn.actions ?? [],
        })),
      );
      retry.current = unanswered
        ? { ...unanswered, conversation_id: c.id }
        : null;
      if (run && retry.current?.request_id === run.id) {
        setEvents(run.events || []);
        if (activeTask(run) || run.status === "completed")
          void send(retry.current.message, undefined, run);
        else setError(run.error || "任务已暂停，可继续");
      }
      return true;
    } catch (e) {
      if (ticket !== opening.current) return false;
      if (review) {
        digestThreads.current.delete(review.card.id);
        newConversation();
        setMCPIDs([]);
        setDigestChat(review);
        setInput(drafts.current["digest:" + review.card.id] || "");
      }
      setError((e as Error).message);
      return false;
    }
  }
  function startMilestone(message: string, scope: MilestoneScope) {
    if (sending.current) return;
    if (!configured || !configs.find((c) => c.id === selected.current)?.verified_at) {
      openSettings("personal");
      return;
    }
    newConversation();
    setMCPIDs([]);
    setApprovalMode("manual");
    setInput("");
    setPanel(true);
    void send(message, { scope });
  }
  async function send(
    message: string,
    start?: { template: AITemplate; parameters: Record<string, string> } | { scope: MilestoneScope },
    attached?: AssistantTask,
    diagnoseTurn?: number,
  ) {
    if (sending.current || !message.trim()) return;
    const useTemplate = start && "template" in start ? start : undefined;
    const scope = start && "scope" in start ? start.scope : undefined;
    const chosen = configs.find((c) => c.id === selected.current);
    if (!chosen?.verified_at) {
      openSettings("personal");
      return;
    }
    opening.current++;
    sending.current = true;
    stopping.current = false;
    remote.current = "";
    setBusy(true);
    setProgress(null);
    setStreamed("");
    setPending(message);
    setEvents([]);
    setFailureCode(undefined);
    setError("");
    controller.current = new AbortController();
    const { signal } = controller.current;
    const page = pathname.replace(/\/$/, "");
    const prior = retry.current;
    const review = !diagnoseTurn && !start && !attached ? activeDigest.current : null;
    const mode = start || approvalLocked ? "manual" : approval.current;
    // The render can still contain a template from the previous chat.
    const selectedTemplate = scope ? null : useTemplate?.template || template;
    const current: AIPendingRequest =
      prior &&
      prior.message === message &&
      (attached ||
        (diagnoseTurn && prior.diagnose_turn === diagnoseTurn &&
          prior.conversation_id === id.current && prior.config_id === selected.current) ||
        (!diagnoseTurn && !prior.diagnose_turn && requestApprovalMode(prior) === mode &&
          (!review || (prior.context?.digest_card === review.card.id &&
            prior.context?.digest_source === (review.source?.id || ""))) &&
          (prior.mcp_ids || []).join(",") === mcpIDs.join(",") &&
          prior.web_enabled === (!start && webEnabled && !publicDemo) &&
          prior.web_config_id === (webEnabled ? selectedWeb.current : "") &&
          prior.config_id === selected.current &&
          prior.conversation_id === id.current))
        ? prior
        : diagnoseTurn ? {
            message,
            diagnose_turn: diagnoseTurn,
            approval_mode: "manual",
            request_id: crypto.randomUUID(),
            config_id: selected.current,
            conversation_id: id.current,
            locale,
          }
        : {
            message,
            approval_mode: mode,
            request_id: crypto.randomUUID(),
            config_id: selected.current,
            conversation_id: id.current,
            locale,
            template_id: selectedTemplate?.id,
            template_version: selectedTemplate?.version,
            parameters: scope ? {} : useTemplate?.parameters || parameters,
            mcp_ids: start ? [] : mcpIDs,
            web_enabled: !start && webEnabled && !publicDemo,
            web_config_id:
              !start && webEnabled ? selectedWeb.current : "",
            context: scope ? { ...scope, page: "/milestone", timezone: timeZone }
            : review ? { ...digestChatContext(review), timezone: timeZone } : {
              page: pathname,
              knowledge: params.get("context") || "",
              milestone: (page === "/milestone" ? params.get("id") : params.get("milestone")) || "",
              project:
                useTemplate?.parameters.project ||
                useTemplate?.parameters.project_id ||
                params.get("project") ||
                "",
              domain: params.get("domain") || "",
              member: params.get("member") || "",
              todo: params.get("todo") || "",
              report: params.get("report") || "",
              date:
                (page === "/calendar" && params.get("day")) ||
                params.get("date") ||
                "",
              timezone:
                ((page === "/calendar" || page === "/statistics") &&
                  params.get("timezone")) ||
                timeZone,
            },
          };
    retry.current = current;
    let success = false;
    try {
      if (!current.conversation_id && !publicDemo) {
        const conversation = await request<AIConversation>(
          "/assistant/conversations",
          {
            method: "POST",
            signal,
            body: JSON.stringify(current),
          },
        );
        if (!alive.current) return;
        current.conversation_id = conversation.id;
        id.current = conversation.id;
        if (review) {
          digestThreads.current.set(review.card.id, conversation.id);
          delete drafts.current["digest:" + review.card.id];
        }
        setCurrent(conversation);
        setConversations((xs) => [
          conversation,
          ...xs.filter((c) => c.id !== conversation.id),
        ]);
      }
      const readConversation = () =>
        request<AIConversation>(
          `/assistant/conversations/${encodeURIComponent(current.conversation_id)}`,
          { cache: "no-store", signal },
        );
      let recovered: AIConversation | undefined;
      const v = await receiveAssistantTurn(
        current,
        signal,
        async () => {
          if (background) {
            const path = taskPath(current.request_id);
            const read = () =>
              request<AssistantTask>(path, { cache: "no-store", signal });
            let admitted = attached;
            // An explicit retry can resume a stopped run, but reconnects only observe it.
            if (!admitted && prior === current) {
              admitted = await read().catch((err) => {
                if (err.status !== 404) throw err;
                return undefined;
              });
              if (admitted && ["failed", "stopped"].includes(admitted.status)) {
                admitted = await request<AssistantTask>(path + "/resume", {
                  method: "POST",
                  signal,
                });
              }
            }
            if (!admitted) {
              admitted = await request<AssistantTask>("/assistant/runs", {
                method: "POST",
                signal,
                body: JSON.stringify({
                  id: current.request_id,
                  chat: current,
                  stream: streaming,
                }),
              }).catch(async (err) => {
                if (signal.aborted || (err.status && err.status < 500))
                  throw err;
                return read().catch(() => {
                  throw err;
                });
              });
            }
            remote.current = path;
            if (stopping.current)
              await request(path + "/stop", { method: "POST" });
            const result = await watchTask(admitted, signal, read, (task) => {
              if (!alive.current) return;
              operations.observeChat(task);
              setStreamed(task.preview || "");
              setEvents(task.events || []);
              setProgress(
                task.status === "queued"
                  ? { phase: "queued", count: 1 }
                  : task.status === "stopping"
                    ? { phase: "stopping", count: 1 }
                    : task.events?.at(-1) || null,
              );
            });
            if (result.status !== "completed") {
              if (result.status === "failed") {
                const saved = await readConversation().catch(() => null);
                if (alive.current && saved?.unanswered?.request_id === current.request_id) {
                  setFailureCode(saved.last_failure?.code);
                  if (saved.last_failure?.run?.length) setEvents(saved.last_failure.run);
                }
              }
              throw Error(result.error || "任务已暂停，可继续");
            }
            recovered = await readConversation();
            const turn = recovered.turns?.find(
              (t) => t.request_id === current.request_id,
            );
            if (!turn) throw new InterruptedReply();
            return { conversation_id: recovered.id, turn };
          } else {
            return request<ChatResult>("/assistant/chat", {
              method: "POST",
              signal,
              body: JSON.stringify(current),
            });
          }
        },
        async () => {
          if (alive.current) setProgress({ phase: "recover", count: 1 });
          recovered = await readConversation();
          return recovered;
        },
      );
      if (!alive.current) return;
      const turn = { ...v.turn, actions: v.turn.actions ?? [] };
      id.current = v.conversation_id;
      if (recovered) {
        setCurrent(recovered);
        // The server may have accepted turns from another tab. Preserve its
        // exact ordering so a diagnostic always targets the displayed reply.
        setTurns((recovered.turns ?? []).map((saved) => ({
          ...saved,
          actions: saved.actions ?? [],
        })));
      } else {
        setTurns((xs) =>
          xs.some((t) => t.request_id === turn.request_id)
            ? xs.map((t) => (t.request_id === turn.request_id ? turn : t))
            : [...xs, turn],
        );
        void request<AIConversation>(
          `/assistant/conversations/${encodeURIComponent(v.conversation_id)}`,
        )
          .then((c) => {
            if (alive.current && id.current === c.id) setCurrent(c);
          })
          .catch(() => {});
      }
      if (turn.actions.some((action) => action.state === "done")) {
        invalidateReadCache();
        window.dispatchEvent(new Event("coflow:assistant-change"));
      }
      retry.current = null;
      success = true;
      void loadConversations().catch(() => {});
    } catch (e) {
      if (alive.current)
        setError(
          (e as Error).name === "AbortError"
            ? "已停止生成，请核对动作卡的执行状态"
            : (e as Error).message,
        );
    } finally {
      sending.current = false;
      remote.current = "";
      if (alive.current) {
        setBusy(false);
        setProgress(null);
        if (success) setPending("");
        if (chosen.scope === "team" && background) void refresh(true);
      }
    }
  }
  function cancel() {
    if (background) {
      stopping.current = true;
      setProgress({ phase: "stopping", count: 1 });
      if (remote.current)
        void request(remote.current + "/stop", { method: "POST" }).catch(
          (err) => {
            if (alive.current) setError(err.message);
          },
        );
      return;
    }
    controller.current?.abort();
  }
  function updateAction(v: AIAction) {
    setTurns((xs) =>
      xs.map((t) => ({
        ...t,
        actions: (t.actions || []).map((a) => (a.id === v.id ? v : a)),
      })),
    );
  }
  async function saveDraft(action: AIAction, title: string, body: string) {
    const v = await request<AIAction>(`/assistant/actions/${action.id}`, {
      method: "PATCH",
      body: JSON.stringify({ title, body }),
    });
    if (alive.current) updateAction(v);
  }
  function act(action: AIAction, decision: AIActionDecision) {
    // Each card owns its pending state and error. Preserve the order of
    // decisions across cards, even when the previous request failed.
    const pending = approvals.current.then(async () => {
      if (!alive.current) return;
      const v = await request<AIAction>(`/assistant/actions/${action.id}`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      });
      if (!alive.current) return;
      updateAction(v);
      if (v.state === "done")
        window.dispatchEvent(new Event("coflow:assistant-change"));
    });
    approvals.current = pending.catch(() => {});
    return pending;
  }
  async function startTemplate(t: AITemplate, p: Record<string, string>) {
    if (sending.current) return;
    if (!configs.some((c) => c.id === selected.current && c.verified_at)) {
      openSettings("personal");
      return;
    }
    newConversation();
    updateTemplate(t);
    setParameters(p);
    setMCPIDs([]);
    setInput("");
    if (pathname.replace(/\/$/, "") !== "/assistant") setPanel(true);
    await send(
      tr("按模板「{title}」执行，先读取真实数据，准备结果供我确认。", {
        title: templateTitle(t, tr),
      }),
      { template: t, parameters: p },
    );
  }
  const value: State = {
    ...operations,
    progress,
    events,
    streamed,
    streaming,
    setStreaming,
    approvalMode,
    setApprovalMode,
    approvalLocked,
    retryModeChanged:
      !!retry.current && !retry.current.diagnose_turn && requestApprovalMode(retry.current) !== approvalMode,
    webEnabled,
    webConfigs,
    webReady,
    webConfigured,
    webError,
    webConfigID,
    setWebConfig,
    refreshWeb,
    openWebSettings,
    setWebEnabled: (enabled) => {
      if (enabled && approval.current === "auto") setApprovalMode("ask");
      setWebEnabled(enabled);
    },
    input,
    setInput,
    current,
    template,
    parameters,
    setTemplate,
    startTemplate,
    startMilestone,
    mcpIDs,
    setMCPIDs: (ids) => {
      if (ids.length && approval.current === "auto") setApprovalMode("ask");
      setMCPIDs(ids);
    },
    manager,
    setManager,
    configs,
    configured,
    ready,
    error,
    configID,
    setConfig,
    turns,
    busy,
    pending,
    panel,
    setPanel,
    openSettings,
    openPersonalSettings: (tab = "profile") => openPersonalSettings(tab),
    send,
    failureCode,
    diagnose: (turn, message) => send(message, undefined, undefined, turn),
    retryPending: async () => {
      if (retry.current) await send(pending, undefined, undefined, retry.current.diagnose_turn);
    },
    cancel,
    refresh,
    applyTeamBudget,
    act,
    saveDraft,
    conversations,
    openConversation,
    newConversation,
    digestChat,
    openDigestChat,
    detachDigest: () => {
      if (sending.current) return;
      if (!id.current && digestChat) delete drafts.current[draftKey()];
      setDigestChat(null);
      retry.current = null;
    },
  };
  return (
    <Context.Provider value={value}>
      {children}
      {personalSettings === "profile" && (
        <PersonalProfile onClose={() => openPersonalSettings(null)} />
      )}
      {(personalSettings === "ai" || personalSettings === "web") && (
        <PersonalAISettings
          key={personalSettings}
          initialTab={personalSettings}
          onClose={() => openPersonalSettings(null)}
        />
      )}

      {!manager && <OperationProgress />}
      {manager && (
        <AssistantManager page={manager} onClose={() => setManager(null)} />
      )}
    </Context.Provider>
  );
}
