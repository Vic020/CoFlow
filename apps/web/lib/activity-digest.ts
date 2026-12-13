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
    state: "queued" | "running" | "done" | "partial" | "failed";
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
export type Tile = DigestCard & {
  module: Module;
  updated: string;
  from: string;
  to: string;
};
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
