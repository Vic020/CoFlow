import type { ActivityEntry } from "./activity";

export const modules = {
  attention: "值得关注",
  timeline: "Timeline",
  todo: "Todo",
  calendar: "Calendar",
  context: "Context",
  discussion: "评论与协作",
  data: "Data",
} as const;
export type Module = keyof typeof modules;
export const moduleKeys = Object.keys(modules) as Module[];
export const priorities = {
  attention: "需关注",
  gap: "进展缺口",
  highlight: "重点",
  progress: "进展",
};
export type DigestCard = {
  id: string;
  title: string;
  summary: string;
  next: string;
  priority: keyof typeof priorities;
  sources: ActivityEntry[];
};
export type DigestSection = {
  from: string;
  to: string;
  updated: string;
  count: number;
  cards: DigestCard[];
  stale?: boolean;
  partial?: boolean;
};
export type DigestBatch = {
  module: Module;
  index: number;
  count: number;
  state: "queued" | "running" | "done" | "reused" | "failed";
  error?: string;
  attempts?: number;
  elapsed_ms?: number;
  tokens?: number;
  events?: { phase: string; state?: string; count: number }[];
};
export type DigestBoard = {
  login: string;
  previous: string | null;
  next: string | null;
  pending: boolean;
  entry_due: boolean;
  settings: {
    config_id?: string;
    config_revision?: number;
    revision: number;
    clock?: string;
    zone?: string;
    login?: boolean;
    entry?: boolean;
    daily?: boolean;
  };
  run: null | {
    id: string;
    trigger: "entry" | "login" | "manual" | "daily";
    state: "queued" | "running" | "done" | "partial" | "failed" | "stopped";
    batches?: DigestBatch[];
    error?: string;
    tokens?: number;
    saved?: number;
    from: string;
    to: string;
    done: number;
    current: Module | "";
    modules: Module[];
    failed: Module[] | null;
  };
  sections: Partial<Record<Module, DigestSection>>;
  reviewed: string[];
};
export type DigestRun = NonNullable<DigestBoard["run"]>;
export type DigestStatus = Pick<
  DigestRun,
  "id" | "state" | "current" | "done" | "modules" | "error" | "batches" | "saved" | "failed"
>;
export const digestStatuses = {
  queued: "已排队",
  running: "运行中",
  done: "已完成",
  failed: "失败",
  partial: "部分完成",
  stopped: "已停止",
  reused: "沿用上次结果",
};
export function digestActive(run?: DigestStatus | null) {
  return run?.state === "running" || run?.state === "queued";
}
export function digestIssue(run: DigestStatus) {
  const failed = run.batches?.filter((step) => step.state === "failed") ?? [];
  const module = run.error
    ? run.modules[run.done]
    : (failed[0]?.module ?? run.failed?.[0]);
  // Keep the banner short without attributing one batch's error to other modules.
  const affected = new Set([
    ...(run.failed ?? []),
    ...failed.map((s) => s.module),
  ]);
  if (module) affected.delete(module);
  return {
    module,
    code: run.error || failed[0]?.error || "unknown",
    other: affected.size,
  };
}
export type Tile = DigestCard & {
  module: Module;
  updated: string;
  from: string;
  to: string;
};
export type DigestChat = { card: Tile; source?: ActivityEntry };

// Keep unrelated page filters out of a card-scoped question. Only IDs
// cross the wire. The server rechecks the card and its sources on each turn.
export function digestChatContext({ card, source }: DigestChat) {
  return {
    page: "/inbox",
    digest_card: card.id,
    digest_source: source?.id || "",
  };
}

export function digestTiles(
  board: DigestBoard,
  filter: Module | "all",
): Tile[] {
  const order = { attention: 0, gap: 1, highlight: 2, progress: 3 };
  return moduleKeys
    .flatMap((module) => {
      const part = board.sections[module];
      if (!part || (filter !== "all" && module !== filter)) return [];
      return part.cards.map((card) => ({
        ...card,
        module,
        from: part.from,
        to: part.to,
        updated: part.updated,
      }));
    })
    .sort((a, b) => order[a.priority] - order[b.priority]);
}

export function nextTile(ids: string[], current: string, reviewed: string[]) {
  const i = ids.indexOf(current);
  return (
    [...ids.slice(i + 1), ...ids.slice(0, i)].find(
      (id) => !reviewed.includes(id),
    ) ?? ""
  );
}
