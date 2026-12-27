import type { AssistantTask } from "./assistant-tasks";
import type { DigestStatus } from "./activity-digest";
import type { AIConversation } from "./assistant";
import type { ContextEntry, ContextNode } from "./context";
export type ContextAIScope = {
  project?: string;
  domain?: string;
  member?: string;
  source_kind?: string;
  source_id?: string;
  source_revision?: string;
  mode?: "extract" | "organize";
};
export type OperationStatus =
  | "running"
  | "stopping"
  | "completed"
  | "failed"
  | "stopped"
  | "unconfirmed";
export type AIOperationStep = {
  source_kind: string;
  source_id: string;
  title: string;
  conversation_id?: string;
  reply?: string;
  replan?: boolean;
  state: "pending" | "running" | "completed" | "failed" | "unconfirmed";
  results: string[];
  error: string;
};
export type AIOperation = {
  events?: AssistantTask["events"];
  tokens?: number;
  id: string;
  fingerprint: string;
  kind: "extract" | "organize";
  status: OperationStatus;
  queued?: boolean;
  rateLimited?: boolean;
  origin: string;
  started_at: string;
  updated_at: string;
  total: number;
  completed: number;
  saved: number;
  review: number;
  results: string[];
  conversations: string[];
  steps: AIOperationStep[];
  error: string;
  reply: string;
  demo: boolean;
};
export type ContextOperationInput = {
  scope: ContextAIScope;
  contextIDs?: string[];
  contextTitles?: Record<string, string>;
  plannedSources?: ContextAIScope[];
  configID: string;
  locale: string;
  origin: string;
  onSaved?: (v: ContextEntry) => void;
};
// Legacy failed steps did not store a conversation ID. Only trust an
// explicit, session-scoped server match for the same batch and step.
export function conversationStep(task: AIOperation, c: AIConversation) {
  if (c.context_task && c.context_task.id !== task.id) return -1;
  const index = task.steps.findIndex((s) => s.conversation_id === c.id);
  if (index !== -1) return index;
  const fallback = c.context_task?.step_index;
  return fallback != null &&
    task.steps[fallback] &&
    !task.steps[fallback].conversation_id
    ? fallback
    : -1;
}
type Client = <T>(
  path: string,
  options?: { method?: string; body?: string; cache?: RequestCache },
) => Promise<T>;
export async function planContextSources(
  client: Client,
  input: Pick<ContextOperationInput, "scope" | "contextIDs" | "contextTitles">,
) {
  const { scope, contextIDs } = input;
  let titles = { ...input.contextTitles };
  let sources: ContextAIScope[] = [scope];
  if (contextIDs)
    sources = contextIDs.map((source_id) => ({
      ...scope,
      source_kind: "context",
      source_id,
    }));
  else if (!scope.source_id) {
    const params = new URLSearchParams({
      project: scope.project || "",
      domain: scope.domain || "",
      member: scope.member || "",
    });
    const tree = await client<{ items: ContextNode[] }>(
      "/context-tree?" + params,
    );
    const nodes = tree.items.filter((n) => n.state !== "archived");
    titles = Object.fromEntries(nodes.map((n) => [n.id, n.title]));
    if (nodes.length)
      sources = nodes.map((n) => ({
        ...scope,
        source_kind: "context",
        source_id: n.id,
      }));
  }
  return { sources: sources.map((s) => ({ ...s })), titles };
}
export const sourceKey = (s: ContextAIScope) =>
  s.source_kind + ":" + s.source_id;
export const extractionPageSize = 20;
export type ExtractionRow = {
  kind: string;
  id: string;
  title: string;
  revision: string;
  updated_at: string;
  covered?: boolean;
};
type ExtractionPreview = {
  items: ExtractionRow[];
  total: number;
  skipped: number;
  snapshot?: string;
};
export const rowKey = (row: ExtractionRow) => row.kind + ":" + row.id;
export type ExtractionMode = "incremental" | "history" | "existing";
export type PlanOptions = {
  mode: ExtractionMode;
  from: string;
  to: string;
  timezone: string;
  offset: number;
  limit?: number;
  kind?: string;
  coverage?: "pending" | "covered" | "all";
  q?: string;
};
export async function previewExtraction(
  client: Client,
  scope: Pick<ContextAIScope, "project" | "domain" | "member">,
  opt: PlanOptions,
): Promise<ExtractionPreview> {
  const limit = opt.limit ?? extractionPageSize;
  const params = new URLSearchParams({
    project: scope.project || "",
    domain: scope.domain || "",
    member: scope.member || "",
  });
  if (opt.mode === "existing") {
    const tree = await client<{ items: ContextNode[] }>(
      "/context-tree?" + params,
    );
    const items = tree.items.filter(
      (n) =>
        n.state !== "archived" &&
        (!opt.q || n.title.toLowerCase().includes(opt.q.trim().toLowerCase())),
    );
    return {
      snapshot: JSON.stringify(items.map((n) => [n.id, n.revision])),
      total: items.length,
      skipped: 0,
      items: items.slice(opt.offset, opt.offset + limit).map((n) => ({
        kind: "context",
        id: n.id,
        title: n.title,
        revision: String(n.revision),
        updated_at: n.updated_at,
      })),
    };
  }
  params.set("limit", String(limit));
  if (opt.kind) params.set("kind", opt.kind);
  if (opt.coverage) params.set("coverage", opt.coverage);
  if (opt.q?.trim()) params.set("q", opt.q.trim());
  params.set("mode", opt.mode);
  params.set("offset", String(opt.offset));
  if (opt.mode === "history") {
    params.set("from", opt.from);
    params.set("to", opt.to);
    params.set("timezone", opt.timezone);
  }
  return client<ExtractionPreview>("/assistant/context-plan?" + params);
}

// Collect only the explicitly requested selection. Do not mix different
// revisions, repeat a page, or send a partial selection after a read error.
export async function allExtractionRows(
  client: Client,
  scope: Pick<ContextAIScope, "project" | "domain" | "member">,
  opt: PlanOptions,
  page: ExtractionPreview,
  signal: AbortSignal,
) {
  const rows = new Map<string, ExtractionRow>();
  const limit = opt.mode === "existing" ? page.total : 100;
  while (rows.size < page.total) {
    signal.throwIfAborted();
    const part =
      rows.size === 0 && opt.offset === 0 && page.items.length === page.total
        ? page
        : await previewExtraction(client, scope, {
            ...opt,
            offset: rows.size,
            limit,
          });
    signal.throwIfAborted();
    if (
      part.snapshot !== page.snapshot ||
      part.total !== page.total ||
      !part.items.length ||
      rows.size + part.items.length > page.total
    )
      throw Error("来源已变化，请刷新后重新选择");
    for (const row of part.items) {
      if (rows.has(rowKey(row))) throw Error("来源已变化，请刷新后重新选择");
      rows.set(rowKey(row), row);
    }
  }
  return rows;
}
type Runtime = {
  input: ContextOperationInput;
  queue: ContextAIScope[] | null;
  index: number;
  items: Map<string, ContextEntry>;
  attempts: Record<number, number>;
  queued: boolean;
  stop: boolean;
  executing: boolean;
  wake?: () => void;
};
export function failureCount(v: AIOperation) {
  return v.steps.filter((s) => s.state === "failed").length;
}
export const operationActive = (v: AIOperation) =>
  v.status === "running" || v.status === "stopping";
export type FailedChat = Pick<AssistantTask, "id" | "updated_at" | "error"> & {
  conversation_id: string;
};
export function digestFailed(run?: DigestStatus | null) {
  return run?.state === "failed" || run?.state === "partial";
}
export function taskFailureKey(
  v: Pick<AIOperation, "id" | "updated_at">,
  kind = "context",
) {
  return kind + ":" + v.id + ":" + v.updated_at;
}
// An acknowledgement belongs to one failed attempt. A later failure on
// the same task must be visible even if its predecessor was dismissed.
export function failureKeys(
  contexts: Pick<AIOperation, "id" | "status" | "updated_at">[],
  chats: FailedChat[],
  digest: DigestStatus | null,
) {
  const keys = contexts
    .filter((v) => v.status === "failed")
    .map((v) => taskFailureKey(v));
  for (const v of chats) keys.push(taskFailureKey(v, "chat"));
  if (digest && digestFailed(digest)) keys.push("digest:" + digest.id);
  return keys;
}
// One Context batch can include both saved and failed conversations.
// Only mark the exact failed steps of a currently unread attempt.
export function unreadFailureConversationIDs(
  operations: readonly AIOperation[],
  failedChats: readonly FailedChat[],
  unreadFailures: readonly string[],
) {
  const ids = new Set<string>();
  if (!unreadFailures.length) return ids;
  const unread = new Set(unreadFailures);
  for (const chat of failedChats) {
    if (chat.conversation_id && unread.has(taskFailureKey(chat, "chat")))
      ids.add(chat.conversation_id);
  }
  for (const operation of operations) {
    if (operation.status !== "failed" || !unread.has(taskFailureKey(operation)))
      continue;
    for (const step of operation.steps) {
      if (step.state === "failed" && step.conversation_id)
        ids.add(step.conversation_id);
    }
  }
  return ids;
}
export const failureReadKey = (identity: string) =>
  "coflow:ai-failures-read:" + identity;
export function readFailureKeys(raw: string | null) {
  try {
    const keys: unknown = JSON.parse(raw || "[]");
    if (Array.isArray(keys))
      return keys.filter((v): v is string => typeof v === "string").slice(-128);
  } catch {}
  return [];
}
export function contextOperationKey(
  v: Pick<
    ContextOperationInput,
    "scope" | "contextIDs" | "configID" | "locale"
  >,
) {
  const s = v.scope;
  return JSON.stringify([
    v.configID,
    s.project || "",
    s.domain || "",
    s.member || "",
    s.source_kind || "",
    s.source_id || "",
    s.mode || "extract",
    v.contextIDs ? [...v.contextIDs].sort() : null,
  ]);
}
function safeOperationOrigin(value: string) {
  if (
    !value.startsWith("/") ||
    value.startsWith("//") ||
    /[\\\x00-\x1f]/.test(value)
  )
    return "/context/";
  const url = new URL(value, "https://coflow.invalid");
  const allowed = new Set([
    "project",
    "domain",
    "member",
    "assignee",
    "todo",
    "report",
    "event",
    "context",
    "knowledge_view",
    "explore_topic",
    "explore_node",
    "filters",
    "date",
    "view",
    "mode",
    "source",
    "tab",
    "group",
  ]);
  for (const key of [...url.searchParams.keys()])
    if (!allowed.has(key)) url.searchParams.delete(key);
  return url.pathname + url.search;
}
export class AIOperationStore {
  records: AIOperation[] = [];
  private chats = new Map<
    string,
    Pick<AssistantTask, "id" | "status" | "updated_at" | "error">
  >();
  runtimes = new Map<string, Runtime>();
  alive = true;
  client: Client;
  changed: () => void;
  notify: () => void;
  demo: boolean;
  background: boolean;
  private remote = new Set<string>();
  private syncing = false;
  listState: "loading" | "ready" | "error";
  constructor(
    client: Client,
    changed: () => void,
    notify: () => void,
    demo = false,
    background = false,
  ) {
    this.client = client;
    this.changed = changed;
    this.notify = notify;
    this.demo = demo;
    this.background = background && !demo;
    this.listState = this.background ? "loading" : "ready";
  }
  canRetry(id: string) {
    if (!this.remote.has(id)) return this.runtimes.has(id);
    return !!this.records
      .find((v) => v.id === id)
      ?.steps.some((s) => s.state !== "completed" && !s.replan);
  }
  get watching() {
    return this.records.some(
      (v) => this.remote.has(v.id) && operationActive(v),
    );
  }
  get failedChats(): FailedChat[] {
    return Array.from(this.chats.entries())
      .filter(([, task]) => task.status === "failed")
      .map(([conversation_id, task]) => ({ conversation_id, ...task }))
      .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
  }
  // The task list is scoped to the current login. Reconcile the latest
  // run per conversation, keeping prompts and streamed text out of storage.
  observeChat(task: AssistantTask) {
    const thread = task.conversation_id;
    if (!this.alive || task.kind !== "chat" || !thread) return;
    const previous = this.chats.get(thread);
    if (
      previous &&
      (Date.parse(previous.updated_at) > Date.parse(task.updated_at) ||
        (previous.id === task.id &&
          previous.status === task.status &&
          previous.updated_at === task.updated_at))
    )
      return;
    const { id, status, updated_at, error } = task;
    this.chats.delete(thread);
    this.chats.set(thread, { id, status, updated_at, error });
    while (this.chats.size > 30)
      this.chats.delete(this.chats.keys().next().value!);
    if (previous?.status === "failed" || status === "failed") this.changed();
  }
  get alertableOperations() {
    // A cached snapshot alone does not establish that an earlier login's
    // failure is still active. Wait for the current server response.
    return this.records.filter(
      (v) =>
        !this.background || this.remote.has(v.id) || this.runtimes.has(v.id),
    );
  }
  async loadOperation(id: string) {
    if (!this.background || !this.alive) return false;
    const task = await this.client<AssistantTask>(
      "/assistant/runs/" + encodeURIComponent(id),
      { cache: "no-store" },
    );
    if (!this.alive || task.kind !== "context" || task.id !== id) return false;
    this.accept(task);
    return true;
  }
  async syncTasks(activeOnly = false) {
    if (!this.background || !this.alive || this.syncing) return;
    this.syncing = true;
    try {
      if (activeOnly) {
        const running = this.records.filter(
          (v) => this.remote.has(v.id) && operationActive(v),
        );
        await Promise.allSettled(
          running.map(async (v) => {
            try {
              const task = await this.client<AssistantTask>(
                "/assistant/runs/" + encodeURIComponent(v.id),
                { cache: "no-store" },
              );
              if (this.alive) this.accept(task);
            } catch (err) {
              if (this.alive && (err as { status?: number }).status === 404) {
                this.remote.delete(v.id);
                this.runtimes.delete(v.id);
                this.publish(v.id, { status: "unconfirmed", queued: false });
              }
            }
          }),
        );
        return;
      }
      if (this.listState === "error") {
        this.listState = "loading";
        this.changed();
      }
      const { items } = await this.client<{ items: AssistantTask[] }>(
        "/assistant/runs",
        { cache: "no-store" },
      );
      for (const task of items.slice().reverse()) {
        if (task.kind === "context") this.accept(task);
        else this.observeChat(task);
      }
      if (this.alive && this.listState !== "ready") {
        this.listState = "ready";
        this.changed();
      }
    } catch (error) {
      if (this.alive && !activeOnly && this.listState !== "ready") {
        this.listState = "error";
        this.changed();
      }
      throw error;
    } finally {
      this.syncing = false;
    }
  }
  private accept(task: AssistantTask) {
    if (!this.alive) return;
    const id = task.id,
      prev = this.records.find((v) => v.id === id);
    const remote = this.remote.has(id);
    if (remote && prev && Date.parse(prev.updated_at) > Date.parse(task.updated_at))
      return;
    // A source can change its name or visibility without changing the run.
    // Never borrow a title from a different item at the same position.
    const steps = (task.steps || []).map((step, i) => {
      const before = prev?.steps[i];
      const kind = step.source_kind || "scope";
      const sameSource = before?.source_kind === kind && before.source_id === step.source_id;
      const localTitle = sameSource && step.state !== "failed" && before.state !== "failed"
        ? before.title : "";
      return { ...step, source_kind: kind, title: step.title || localTitle };
    });
    if (
      remote && prev?.updated_at === task.updated_at &&
      steps.every((s, i) => s.title === prev.steps[i]?.title)
    ) return;
    this.remote.add(id);
    const results = [...new Set(steps.flatMap((v) => v.results))];
    const next: AIOperation = {
      id,
      fingerprint: prev?.fingerprint || id,
      origin: prev?.origin || "/context",
      kind: task.organize ? "organize" : "extract",
      demo: false,
      status: task.status === "queued" ? "running" : task.status,
      queued: task.status === "queued",
      started_at: task.started_at,
      updated_at: task.updated_at,
      steps,
      total: steps.length,
      completed: steps.filter((v) => v.state === "completed").length,
      results,
      saved: results.length,
      review: steps.reduce((sum, v) => sum + (v.review || 0), 0),
      conversations: [],
      error: task.error || "",
      reply: "",
      events: task.events,
      tokens: task.tokens,
    };
    this.records = prev
      ? this.records.map((v) => (v.id === id ? next : v))
      : [next, ...this.records];
    this.changed();
    const runtime = this.runtimes.get(id);
    if (
      prev &&
      (next.saved !== prev.saved || next.completed !== prev.completed)
    ) {
      this.notify();
      if (runtime?.input.onSaved) {
        for (const [i, step] of steps.entries()) {
          if (prev.steps[i]?.state === step.state) continue;
          for (const result of step.results)
            void this.client<ContextEntry>(
              "/context/" + encodeURIComponent(result),
              { cache: "no-store" },
            )
              .then((entry) => {
                if (this.alive) runtime.input.onSaved?.(entry);
              })
              .catch(() => {});
        }
      }
    }
    if (next.status === "completed") this.runtimes.delete(id);
  }
  private control(id: string, action: "resume" | "stop") {
    void this.client<AssistantTask>(
      "/assistant/runs/" + encodeURIComponent(id) + "/" + action,
      { method: "POST" },
    )
      .then((v) => this.accept(v))
      .catch((e: Error) => {
        if (!this.alive) return;
        this.records = this.records.map((v) =>
          v.id === id ? { ...v, error: e.message } : v,
        );
        this.changed();
      });
  }
  private publish(id: string, patch: Partial<AIOperation>) {
    if (!this.alive) return;
    this.records = this.records.map((v) =>
      v.id === id
        ? { ...v, ...patch, updated_at: new Date().toISOString() }
        : v,
    );
    this.changed();
  }
  private step(id: string, index: number, patch: Partial<AIOperationStep>) {
    const current = this.records.find((v) => v.id === id);
    if (current)
      this.publish(id, {
        steps: current.steps.map((v, i) =>
          i === index ? { ...v, ...patch } : v,
        ),
      });
  }
  start(input: ContextOperationInput) {
    if (!this.alive) return "";
    input = {
      ...input,
      scope: { ...input.scope },
      plannedSources: input.plannedSources?.map((s) => ({ ...s })),
      contextTitles: input.contextTitles
        ? { ...input.contextTitles }
        : undefined,
      contextIDs: input.contextIDs ? [...input.contextIDs] : undefined,
    };
    const fingerprint = contextOperationKey(input);
    const running = this.records.find(
      (v) => v.fingerprint === fingerprint && operationActive(v),
    );
    if (running) return running.id;
    const id = crypto.randomUUID(),
      now = new Date().toISOString();
    this.records = [
      {
        id,
        fingerprint,
        kind:
          (input.plannedSources?.[0]?.mode ?? input.scope.mode) === "organize"
            ? "organize"
            : "extract",
        status: "running",
        origin: safeOperationOrigin(input.origin),
        started_at: now,
        updated_at: now,
        total: 0,
        completed: 0,
        saved: 0,
        review: 0,
        results: [],
        conversations: [],
        steps: [],
        error: "",
        reply: "",
        demo: this.demo,
      },
      ...this.records.filter(operationActive),
      ...this.records.filter((v) => !operationActive(v)).slice(0, 29),
    ];
    const retained = new Set(this.records.map((v) => v.id));
    for (const key of this.runtimes.keys())
      if (!retained.has(key)) this.runtimes.delete(key);
    this.runtimes.set(id, {
      input,
      queue: null,
      index: 0,
      items: new Map(),
      attempts: {},
      queued: false,
      stop: false,
      executing: false,
    });
    this.changed();
    this.schedule(id);
    return id;
  }
  stop(id: string) {
    if (this.remote.has(id)) return this.control(id, "stop");
    const r = this.runtimes.get(id);
    if (r?.queued) {
      r.queued = false;
      this.publish(id, { status: "stopped", queued: false });
    } else if (r?.executing) {
      r.stop = true;
      r.wake?.();
      this.publish(id, { status: "stopping" });
    }
  }
  retry(id: string) {
    if (this.remote.has(id)) return this.control(id, "resume");
    const r = this.runtimes.get(id),
      v = this.records.find((x) => x.id === id);
    if (
      !this.alive ||
      !r ||
      r.executing ||
      !v ||
      !["failed", "stopped"].includes(v.status)
    )
      return;
    r.index = 0;
    r.stop = false;
    this.publish(id, { status: "running", error: "" });
    this.schedule(id);
  }
  dispose() {
    this.alive = false;
    for (const r of this.runtimes.values()) {
      r.stop = true;
      r.wake?.();
    }
    this.runtimes.clear();
    this.remote.clear();
    this.chats.clear();
  }
  // Chat serializes model requests per user. Keep this browser's batches in
  // submission order instead of racing the server's conversation lock.
  private schedule(id: string) {
    if ([...this.runtimes.values()].some((r) => r.executing)) {
      this.runtimes.get(id)!.queued = true;
      this.publish(id, { queued: true });
      return;
    }
    void this.execute(id);
  }
  private async execute(id: string) {
    const r = this.runtimes.get(id);
    if (!r || r.executing || !this.alive) return;
    r.queued = false;
    r.executing = true;
    this.publish(id, { queued: false });
    const { scope, contextIDs, configID, locale } = r.input;
    try {
      if (!r.queue) {
        const plan = r.input.plannedSources
          ? {
              sources: r.input.plannedSources,
              titles: r.input.contextTitles || {},
            }
          : contextIDs
            ? {
                sources: contextIDs.map((source_id) => ({
                  ...scope,
                  source_kind: "context",
                  source_id,
                })),
                titles: r.input.contextTitles || {},
              }
            : scope.source_id
              ? { sources: [scope], titles: r.input.contextTitles || {} }
              : await planContextSources(this.client, r.input);
        const queue = plan.sources,
          titles = plan.titles;
        r.queue = queue;
        this.publish(id, {
          total: queue.length,
          steps: queue.map((v) => ({
            source_kind: v.source_kind || "scope",
            source_id: v.source_id || "",
            title: titles[sourceKey(v)] || titles[v.source_id || ""] || "",
            state: "pending",
            results: [],
            error: "",
          })),
        });
      }
      if (this.background && this.alive && !r.stop && r.queue.length) {
        const admitted = await this.client<AssistantTask>("/assistant/runs", {
          method: "POST",
          body: JSON.stringify({
            id,
            sources: r.queue.map((source) => ({
              ...source,
              config_id: configID,
              locale,
            })),
          }),
        }).catch(async (error) => {
          if (error.status && error.status < 500) throw error;
          return this.client<AssistantTask>(
            "/assistant/runs/" + encodeURIComponent(id),
            { cache: "no-store" },
          ).catch(() => {
            throw error;
          });
        });
        this.accept(admitted);
        if (this.alive && r.stop) this.control(id, "stop");
        return;
      }
      while (this.alive && !r.stop && r.index < r.queue.length) {
        const current = this.records.find((x) => x.id === id)!;
        if (
          current.steps[r.index].state === "completed" ||
          current.steps[r.index].replan
        ) {
          r.index++;
          continue;
        }
        this.step(id, r.index, { state: "running", error: "", reply: "" });
        const source = r.queue[r.index];
        const submit = () =>
          this.client<{
            items: ContextEntry[];
            errors: string[];
            reply: string;
            conversation_id?: string;
            replan?: boolean;
          }>("/assistant/context-auto", {
            method: "POST",
            body: JSON.stringify({
              ...source,
              config_id: configID,
              request_id: `${id}-${r.index}-${r.attempts[r.index] || 0}`,
              locale,
            }),
          });
        // Only the local pre-admission limiter guarantees no model or write ran.
        // Wake immediately when stopped. All other errors retain manual recovery.
        const result = await submit().catch(async (error: unknown) => {
          if (!this.alive || r.stop) return;
          if (
            !(error instanceof Error) ||
            (error as { status?: number }).status !== 429 ||
            error.message !== "模型请求过于频繁，请一分钟后再试"
          )
            throw error;
          this.publish(id, { rateLimited: true });
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, 60_000);
            r.wake = () => {
              clearTimeout(timer);
              resolve();
            };
          });
          r.wake = undefined;
          this.publish(id, { rateLimited: false });
          if (this.alive && !r.stop) return submit();
        });
        if (!this.alive) return;
        if (!result) {
          this.step(id, r.index, { state: "pending" });
          break;
        }
        for (const item of result.items) {
          r.items.set(item.id, item);
          r.input.onSaved?.(item);
        }
        const v = this.records.find((x) => x.id === id)!;
        this.publish(id, {
          saved: r.items.size,
          review: [...r.items.values()].filter(
            (x) => x.needs_review || x.state === "pending",
          ).length,
          results: [...r.items.keys()],
          conversations: result.conversation_id
            ? [...new Set([...v.conversations, result.conversation_id])]
            : v.conversations,
          reply: result.reply.slice(0, 2000),
        });
        this.step(id, r.index, {
          reply: result.reply.slice(0, 2000),
          conversation_id: result.conversation_id,
          results: [
            ...new Set([
              ...(v.steps[r.index]?.results || []),
              ...result.items.map((item) => item.id),
            ]),
          ],
        });
        this.notify();
        if (result.errors.length) {
          r.attempts[r.index] = (r.attempts[r.index] || 0) + 1;
          this.step(id, r.index, {
            state: "failed",
            replan: result.replan,
            error: [...new Set(result.errors)].join(" · "),
          });
        } else {
          this.step(id, r.index, { state: "completed" });
          this.publish(id, { completed: v.completed + 1 });
        }
        r.index++;
      }
      if (!this.alive) return;
      const failures = this.records
        .find((x) => x.id === id)!
        .steps.filter((step) => step.state === "failed");
      this.publish(id, {
        status: r.stop ? "stopped" : failures.length ? "failed" : "completed",
        error: failures[0]?.error || "",
      });
    } catch (e) {
      this.step(id, r.index, {
        state: "failed",
        error: e instanceof Error ? e.message : "AI 操作失败",
      });
      this.publish(id, {
        status: "failed",
        error: e instanceof Error ? e.message : "AI 操作失败",
      });
    } finally {
      r.executing = false;
      const done = this.records.find((v) => v.id === id);
      if (
        done?.status === "completed" ||
        (done?.steps.length &&
          done.steps.every((s) => s.state === "completed" || s.replan))
      )
        this.runtimes.delete(id);
      const next = [...this.runtimes].find(([, runtime]) => runtime.queued);
      if (this.alive && next) void this.execute(next[0]);
    }
  }
  // Persist only scoped identifiers/counts; never bodies, replies, errors, keys or executable callbacks.
  snapshot() {
    return this.records.map(
      ({ error, reply, queued, rateLimited, steps, events, ...v }) => ({
        ...v,
        steps: steps.map(({ title, error, reply, ...step }) => step),
      }),
    );
  }
  restore(value: unknown) {
    if (!Array.isArray(value)) return;
    const states = [
      "running",
      "stopping",
      "completed",
      "failed",
      "stopped",
      "unconfirmed",
    ];
    this.records = value.slice(0, 30).flatMap((v) => {
      if (
        !v ||
        typeof v.id !== "string" ||
        !/^[\w-]{1,100}$/.test(v.id) ||
        !states.includes(v.status) ||
        !["extract", "organize"].includes(v.kind) ||
        typeof v.fingerprint !== "string" ||
        v.fingerprint.length > 200000 ||
        typeof v.origin !== "string" ||
        safeOperationOrigin(v.origin) !== v.origin ||
        v.origin.length > 3000 ||
        !Number.isFinite(Date.parse(v.started_at)) ||
        !Number.isFinite(Date.parse(v.updated_at))
      )
        return [];
      const ids = (xs: unknown) =>
        Array.isArray(xs)
          ? xs
              .filter(
                (x): x is string =>
                  typeof x === "string" && /^[\w-]{1,160}$/.test(x),
              )
              .slice(0, 1000)
          : [];
      const count = (x: unknown) =>
        typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= 5000
          ? x
          : 0;
      return [
        {
          id: v.id,
          fingerprint: v.fingerprint,
          kind: v.kind,
          status: ["running", "stopping"].includes(v.status)
            ? "unconfirmed"
            : v.status,
          origin: v.origin,
          started_at: v.started_at,
          updated_at: v.updated_at,
          total: count(v.total),
          completed: count(v.completed),
          saved: count(v.saved),
          review: count(v.review),
          results: ids(v.results),
          conversations: ids(v.conversations),
          steps: Array.isArray(v.steps)
            ? v.steps.slice(0, 5000).flatMap((step: unknown) => {
                if (!step || typeof step !== "object") return [];
                const x = step as Record<string, unknown>;
                if (
                  typeof x.source_kind !== "string" ||
                  !["scope", "context", "todo", "report", "calendar"].includes(
                    x.source_kind,
                  ) ||
                  typeof x.source_id !== "string" ||
                  (x.source_id !== "" && !/^[\w-]{1,160}$/.test(x.source_id)) ||
                  ![
                    "pending",
                    "running",
                    "completed",
                    "failed",
                    "unconfirmed",
                  ].includes(String(x.state))
                )
                  return [];
                return [
                  {
                    source_kind: x.source_kind,
                    source_id: x.source_id,
                    title: "",
                    state: x.state === "running" ? "unconfirmed" : x.state,
                    results: ids(x.results),
                    error: "",
                  } as AIOperationStep,
                ];
              })
            : [],
          error: "",
          reply: "",
          demo: !!v.demo,
        } as AIOperation,
      ];
    });
    this.changed();
  }
}
