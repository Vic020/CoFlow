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
  reply?: string;
  replan?: boolean;
  state: "pending" | "running" | "completed" | "failed" | "unconfirmed";
  results: string[];
  error: string;
};
export type AIOperation = {
  id: string;
  fingerprint: string;
  kind: "extract" | "organize";
  status: OperationStatus;
  queued?: boolean;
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
type Client = <T>(
  path: string,
  options?: { method?: string; body?: string },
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
export const extractionPageSize = 10;
export type ExtractionMode = "incremental" | "history" | "existing";
export type PlanOptions = {
  mode: ExtractionMode;
  from: string;
  to: string;
  timezone: string;
  offset: number;
};
export async function previewExtraction(
  client: Client,
  scope: ContextAIScope,
  opt: PlanOptions,
) {
  const params = new URLSearchParams({
    project: scope.project || "",
    domain: scope.domain || "",
    member: scope.member || "",
  });
  if (opt.mode === "existing") {
    const tree = await client<{ items: ContextNode[] }>(
      "/context-tree?" + params,
    );
    const items = tree.items.filter((n) => n.state !== "archived");
    return {
      total: items.length,
      skipped: 0,
      items: items
        .slice(opt.offset, opt.offset + extractionPageSize)
        .map((n) => ({
          kind: "context",
          id: n.id,
          title: n.title,
          revision: String(n.revision),
          updated_at: n.updated_at,
        })),
    };
  }
  params.set("mode", opt.mode);
  params.set("offset", String(opt.offset));
  if (opt.mode === "history") {
    params.set("from", opt.from);
    params.set("to", opt.to);
    params.set("timezone", opt.timezone);
  }
  return client<{
    items: {
      kind: string;
      id: string;
      title: string;
      revision: string;
      updated_at: string;
    }[];
    total: number;
    skipped: number;
  }>("/assistant/context-plan?" + params);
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
};
export function failureCount(v: AIOperation) {
  return v.steps.filter((s) => s.state === "failed").length;
}
export const operationActive = (v: AIOperation) =>
  v.status === "running" || v.status === "stopping";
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
  runtimes = new Map<string, Runtime>();
  alive = true;
  client: Client;
  changed: () => void;
  notify: () => void;
  demo: boolean;
  constructor(
    client: Client,
    changed: () => void,
    notify: () => void,
    demo = false,
  ) {
    this.client = client;
    this.changed = changed;
    this.notify = notify;
    this.demo = demo;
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
    const r = this.runtimes.get(id);
    if (r?.queued) {
      r.queued = false;
      this.publish(id, { status: "stopped", queued: false });
    } else if (r?.executing) {
      r.stop = true;
      this.publish(id, { status: "stopping" });
    }
  }
  retry(id: string) {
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
    for (const r of this.runtimes.values()) r.stop = true;
    this.runtimes.clear();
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
        const result = await this.client<{
          items: ContextEntry[];
          errors: string[];
          reply: string;
          conversation_id?: string;
          replan?: boolean;
        }>("/assistant/context-auto", {
          method: "POST",
          body: JSON.stringify({
            ...r.queue[r.index],
            config_id: configID,
            request_id: `${id}-${r.index}-${r.attempts[r.index] || 0}`,
            locale,
          }),
        });
        if (!this.alive) return;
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
    return this.records.map(({ error, reply, queued, steps, ...v }) => ({
      ...v,
      steps: steps.map(({ title, error, reply, ...step }) => step),
    }));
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
