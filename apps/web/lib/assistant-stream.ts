import type { AIConversation, AIPendingRequest, AITurn } from "./assistant";

export type ChatProgress = {
  phase:
    | "queued"
    | "stopping"
    | "usage"
    | "review"
    | "memory"
    | "continue"
    | "model"
    | "retry"
    | "tools"
    | "summary"
    | "recover"
    | "tool"
    | "compact"
    | "skipped";
  elapsed_ms?: number;
  items?: number;
  has_more?: boolean;
  reason?: string;
  tokens?: number;
  tool?: string;
  state?: "read" | "prepared" | "failed";
  count: number;
};
export type ChatResult = { conversation_id: string; turn: AITurn };
export class InterruptedReply extends Error {
  constructor() {
    super("模型流已中断，请重试同一请求");
  }
}

// A dropped response may have been committed. Check the authenticated
// conversation once; never resubmit the POST or replay a tool here.
export async function receiveAssistantTurn(
  input: AIPendingRequest,
  signal: AbortSignal,
  send: () => Promise<ChatResult>,
  read: () => Promise<AIConversation>,
): Promise<ChatResult> {
  try {
    return await send();
  } catch (error) {
    const status = (error as { status?: number })?.status;
    const uncertain =
      error instanceof InterruptedReply ||
      error instanceof TypeError ||
      error instanceof SyntaxError ||
      status === 502 ||
      status === 503 ||
      status === 504;
    if (!uncertain || signal.aborted || !input.conversation_id) throw error;
    const saved = await read().catch(() => null);
    signal.throwIfAborted();
    if (
      saved?.id === input.conversation_id &&
      saved.config_id === input.config_id
    ) {
      const turn = saved.turns?.find(
        (t) =>
          t.request_id === input.request_id && t.user === input.message.trim(),
      );
      if (turn) return { conversation_id: saved.id, turn };
    }
    if (status) throw error;
    throw new InterruptedReply();
  }
}

export async function consumeAssistantStream(
  body: ReadableStream<Uint8Array>,
  onDelta: (s: string) => void,
  onProgress?: (v: ChatProgress) => void,
): Promise<ChatResult> {
  const reader = body.getReader(),
    decoder = new TextDecoder();
  let buffer = "";
  let result: ChatResult | undefined;
  let size = 0;
  function event(raw: string) {
    let kind = "",
      data = "";
    for (const line of raw.split("\n")) {
      if (line.startsWith("event:")) kind = line.slice(6).trim();
      if (line.startsWith("data:")) data += line.slice(5).trimStart() + "\n";
    }
    if (!data) return;
    const v = JSON.parse(data);
    if (
      kind === "progress" &&
      [
        "model",
        "usage",
        "continue",
        "review",
        "memory",
        "tools",
        "summary",
        "retry",
        "compact",
        "skipped",
        "tool",
      ].includes(v.phase) &&
      Number.isSafeInteger(v.count) &&
      v.count > 0
    ) {
      const stats: Partial<ChatProgress> = {};
      for (const field of ["elapsed_ms", "tokens", "items"] as const) {
        if (Number.isSafeInteger(v[field]) && v[field] >= 0)
          stats[field] = v[field];
      }
      if (v.phase !== "tool")
        onProgress?.({ phase: v.phase, count: v.count, ...stats });
      else if (
        typeof v.tool === "string" &&
        /^[a-z_]{1,64}$/.test(v.tool) &&
        ["read", "prepared", "failed"].includes(v.state)
      ) {
        onProgress?.({
          phase: "tool",
          count: v.count,
          tool: v.tool,
          state: v.state,
          ...(v.has_more === true ? { has_more: true } : {}),
          ...(typeof v.reason === "string" && /^[a-z_]{1,32}$/.test(v.reason)
            ? { reason: v.reason }
            : {}),
          ...stats,
        });
      }
    }
    if (kind === "delta") onDelta(String(v.text || ""));
    if (kind === "done") {
      if (!v.conversation_id || !v.turn) throw new InterruptedReply();
      result = v;
    }
    if (kind === "error") throw Error(v.error || "Stream failed");
  }
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 2 * 1024 * 1024) throw Error("Response too large");
      buffer = (buffer + decoder.decode(chunk.value, { stream: true })).replace(
        /\r\n/g,
        "\n",
      );
      let pos;
      while ((pos = buffer.indexOf("\n\n")) >= 0) {
        event(buffer.slice(0, pos));
        buffer = buffer.slice(pos + 2);
      }
      if (result) return result;
    }
    throw new InterruptedReply();
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
