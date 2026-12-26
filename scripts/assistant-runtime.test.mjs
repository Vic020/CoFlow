import { runDiagnostics } from "../apps/web/lib/assistant-diagnostics.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {
  consumeAssistantStream,
  InterruptedReply,
  receiveAssistantTurn,
} from "../apps/web/lib/assistant-stream.ts";

const pending = {
  conversation_id: "chat-a",
  config_id: "test-model",
  request_id: "request-a",
  message: "  Review  ",
};
const turn = {
  request_id: pending.request_id,
  user: "Review",
  reply: "Saved",
  actions: [],
};
const saved = {
  id: pending.conversation_id,
  config_id: pending.config_id,
  turns: [turn],
};
const disconnected = async () => {
  throw new InterruptedReply();
};

test("a missing final event can only recover the matching persisted chat turn", async () => {
  const signal = new AbortController().signal;
  let sent = 0,
    reads = 0;
  const recovered = await receiveAssistantTurn(
    pending,
    signal,
    async () => {
      sent++;
      throw TypeError("network");
    },
    async () => {
      reads++;
      return saved;
    },
  );
  assert.equal(recovered.turn.reply, "Saved");
  assert.equal(sent, 1);
  assert.equal(reads, 1);
  for (const patch of [
    { id: "other" },
    { config_id: "other" },
    { turns: [] },
    { turns: [{ ...turn, request_id: "other" }] },
    { turns: [{ ...turn, user: "another request" }] },
  ]) {
    await assert.rejects(
      receiveAssistantTurn(pending, signal, disconnected, async () => ({
        ...saved,
        ...patch,
      })),
      InterruptedReply,
    );
  }
});

test("cancellation and explicit server errors never start recovery or resubmit", async () => {
  for (const cancel of [true, false]) {
    const controller = new AbortController();
    let reads = 0;
    const failure = cancel
      ? new InterruptedReply()
      : new Error("Invalid configuration");
    await assert.rejects(
      receiveAssistantTurn(
        pending,
        controller.signal,
        async () => {
          if (cancel) controller.abort();
          throw failure;
        },
        async () => {
          reads++;
          return saved;
        },
      ),
      (e) => e === failure,
    );
    assert.equal(reads, 0);
  }
});

test("stream progress is bounded to known phases, final response survives failed stream cleanup", async () => {
  const body = new ReadableStream({
    start(c) {
      const events =
        ["model", "tools", "retry", "summary", "unknown"]
          .map(
            (phase) =>
              "event: progress\r\ndata: " +
              JSON.stringify({ phase, count: 1 }) +
              "\r\n\r\n",
          )
          .join("") +
        "event: done\r\ndata: " +
        JSON.stringify({ conversation_id: saved.id, turn }) +
        "\r\n\r\n";
      for (const b of new TextEncoder().encode(events))
        c.enqueue(Uint8Array.of(b));
    },
    cancel() {
      throw Error("connection closed");
    },
  });
  const phases = [];
  const result = await consumeAssistantStream(
    body,
    () => assert.fail(),
    (item) => phases.push(item.phase),
  );
  assert.deepEqual(phases, ["model", "tools", "retry", "summary"]);
  assert.deepEqual(result.turn, turn);
});

test("tool events contain only safe metadata and remain available after a terminal error", async () => {
  const events = [
    { phase: "model", count: 1 },
    {
      phase: "tool",
      count: 1,
      tool: "read_context",
      state: "read",
      arguments: "private",
      text: "untrusted",
    },
    { phase: "tool", count: 1, tool: "invalid label", state: "read" },
    { phase: "tool", count: 1, tool: "read_context", state: "invalid" },
    { phase: "compact", count: 2 },
    { phase: "skipped", count: 4 },
  ];
  const body = new ReadableStream({
    start(c) {
      c.enqueue(
        new TextEncoder().encode(
          events
            .map(
              (event) =>
                "event: progress\ndata: " + JSON.stringify(event) + "\n\n",
            )
            .join("") + 'event: error\ndata: {"error":"truncated"}\n\n',
        ),
      );
      c.close();
    },
  });
  const observed = [];
  await assert.rejects(
    consumeAssistantStream(
      body,
      () => assert.fail(),
      (event) => observed.push(event),
    ),
    /truncated/,
  );
  assert.deepEqual(observed, [
    events[0],
    { phase: "tool", count: 1, tool: "read_context", state: "read" },
    events[4],
    events[5],
  ]);
});

test("task observer tolerates a dropped read and detaches on abort", async () => {
  const { watchTask } = await import("../apps/web/lib/assistant-tasks.ts");
  const controller = new AbortController();
  let reads = 0;
  const seen = [];
  const done = await watchTask(
    { id: "t", status: "running" },
    controller.signal,
    async () => {
      if (++reads === 1) throw new TypeError("offline");
      return { id: "t", status: "completed" };
    },
    (v) => seen.push(v.status),
  );
  assert.equal(done.status, "completed");
  assert.equal(reads, 2);
  const pending = watchTask(
    { id: "t", status: "running" },
    controller.signal,
    async () => assert.fail(),
    () => {},
  );
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
});

test("diagnostic counts distinguish repeated drafts, gaps, missing receipts and committed measurements", () => {
  const action = {
    kind: "propose_milestone",
    state: "pending",
    payload: {
      milestone: { action: "checkin", points: [{}, {}, {}] },
      uncovered_dates: ["2026-01-04"],
    },
  };
  const turn = {
    run: [
      {
        phase: "tool",
        tool: "find_reports",
        state: "read",
        count: 1,
        items: 3,
        has_more: true,
      },
      {
        phase: "tool",
        tool: "propose_milestone",
        state: "prepared",
        count: 2,
        items: 1,
      },
      { phase: "review", count: 2 },
      {
        phase: "tool",
        tool: "propose_milestone",
        state: "prepared",
        count: 3,
        items: 3,
      },
    ],
    actions: [action],
  };
  const result = () => runDiagnostics({ turn, number: 2 });
  assert.equal(result().reads, 1);
  assert.equal(result().steps[0].has_more, true);
  assert.equal(result().steps[2].phase, "review");
  assert.equal(result().pending, 1);
  assert.equal(result().uncovered, 1);
  assert.equal(result().actions[0].prepared, 3);
  assert.equal(result().actions[0].recorded, undefined);
  action.state = "done";
  delete action.payload.uncovered_dates;
  assert.equal(result().mismatch, false);
  assert.equal(result().actions[0].recorded, undefined);
  action.result = { recorded_count: 1 };
  assert.equal(result().mismatch, true);
  action.result.recorded_count = 3;
  assert.equal(result().mismatch, false);
  assert.equal(result().done, 1);
  assert.equal(result().uncovered, 0);
});

test("collection diagnostics compare links and measurements separately and omit source details", () => {
  const action = {
    kind: "propose_milestone",
    state: "done",
    payload: {
      milestone: {
        action: "collect",
        report_ids: ["private-id"],
        points: [{}, {}],
      },
      collected_reports: [{ title: "private-title" }],
    },
    result: { linked_count: 0, recorded_count: 2 },
  };
  const report = () =>
    runDiagnostics({ turn: { actions: [action] }, number: 1 });
  assert.equal(report().mismatch, true);
  action.result.linked_count = 1;
  assert.equal(report().mismatch, false);
  assert.equal(report().actions[0].reports, 1);
  assert.equal(report().actions[0].recorded, 2);
  assert.doesNotMatch(JSON.stringify(report()), /private/);
  delete action.payload.milestone.points;
  action.result.recorded_count = 0;
  assert.equal(report().actions[0].recorded, undefined);
  const context = runDiagnostics({
    number: 1,
    workflow: "context",
    failure: "result_too_large",
  });
  assert.equal(context.failure, "result_too_large");
  assert.equal(context.workflow, "context");
  assert.equal(
    runDiagnostics({ number: 1, workflow: "private" }).workflow,
    undefined,
  );
});

test("portable diagnostics drop private content, arbitrary MCP names and untrusted fields", () => {
  const secret = "sensitive";
  const turn = {
    request_id: secret,
    user: secret,
    reply: secret,
    links: [{ title: secret, url: secret }],
    actions: [
      {
        id: secret,
        title: secret,
        kind: secret,
        state: "failed",
        payload: { body: secret },
        result: { error: secret, error_code: "conflict" },
      },
    ],
    trace: [{ name: secret, state: secret, at: secret }],
    usage: { known: true, total: secret },
  };
  const report = runDiagnostics({ turn, number: 1 });
  assert.equal(report.actions[0].reason, "conflict");
  assert.equal(report.steps[0].tool, "unknown");
  assert.equal(JSON.stringify(report).includes(secret), false);
  const events = [
    {
      phase: secret,
      state: secret,
      tool: secret,
      reason: secret,
      tokens: secret,
      count: secret,
      items: secret,
      arguments: secret,
    },
  ];
  const failed = runDiagnostics({ events, number: 1, failure: secret });
  assert.equal(failed.failure, "unknown");
  assert.equal(JSON.stringify(failed).includes(secret), false);
  assert.equal(
    runDiagnostics({ events, number: 1, running: true }).failure,
    undefined,
  );
  assert.equal(
    runDiagnostics({ events, number: 1, failure: "http_429" }).failure,
    "http_429",
  );
});
