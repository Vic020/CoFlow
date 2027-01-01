import type { AIPendingRequest } from "./assistant";
import type { ChatProgress } from "./assistant-stream";
import type { AIOperationStep } from "./ai-operations";

export type AssistantTask = {
  id: string;
  kind: "chat" | "context";
  status:
    | "queued"
    | "running"
    | "stopping"
    | "completed"
    | "failed"
    | "stopped";
  started_at: string;
  updated_at: string;
  conversation_id?: string;
  pending?: AIPendingRequest;
  preview?: string;
  events?: ChatProgress[];
  tokens: number;
  steps?: (Omit<AIOperationStep, "title"> & {
    title?: string;
    review: number;
    conversation_id?: string;
  })[];
  organize?: boolean;
  error?: string;
};
export const activeTask = (v: AssistantTask) =>
  ["queued", "running", "stopping"].includes(v.status);
export const taskPath = (id: string) =>
  "/assistant/runs/" + encodeURIComponent(id);

// Go timestamps can differ within a millisecond. Compare instants first so
// offsets and fractional seconds with omitted trailing zeroes still agree.
export function compareTaskTimes(a: string, b: string) {
  if (a === b) return 0;
  const diff = Date.parse(a) - Date.parse(b);
  if (diff !== 0) return diff;
  const fraction = (s: string) => Number((/\.(\d+)/.exec(s)?.[1] ?? "").padEnd(9, "0"));
  return fraction(a) - fraction(b);
}

function delay(signal: AbortSignal, ms: number) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    function abort() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
}

// Observe the admitted task. Transport retries here are reads only.
export async function watchTask(
  initial: AssistantTask,
  signal: AbortSignal,
  read: () => Promise<AssistantTask>,
  update: (task: AssistantTask) => void,
) {
  let current = initial,
    failures = 0;
  while (true) {
    signal.throwIfAborted();
    update(current);
    if (!activeTask(current)) return current;
    await delay(
      signal,
      failures
        ? Math.min(8000, 1000 * 2 ** failures)
        : current.preview
          ? 400
          : 800,
    );
    try {
      current = await read();
      failures = 0;
    } catch (error) {
      const status = (error as { status?: number }).status;
      if (
        signal.aborted ||
        (status && status < 500 && status !== 0 && status !== 429) ||
        ++failures > 6
      )
        throw error;
    }
  }
}
