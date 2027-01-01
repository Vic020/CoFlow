import test from "node:test";
import assert from "node:assert/strict";
import {
  operationDiagnostic,
  chatTaskDiagnostic,
  digestTaskDiagnostic,
} from "../apps/web/lib/operation-diagnostic.ts";
import {
  pendingContextTask,
  chatFailureMessage,
} from "../apps/web/lib/assistant.ts";
import {
  AIOperationStore,
  failureKeys,
  failureReadKey,
  readFailureKeys,
  unreadFailureConversationIDs,
  conversationStep,
  planContextSources,
  previewExtraction,
  allExtractionRows,
} from "../apps/web/lib/ai-operations.ts";

test("failure reminders follow the latest run and never persist chat content", async () => {
  const chat = {
    id: "turn-one",
    kind: "chat",
    conversation_id: "thread",
    updated_at: "2026-06-01",
    status: "failed",
    preview: "synthetic preview",
    error: "synthetic failure",
  };
  let job = {
    id: "source",
    kind: "context",
    status: "failed",
    started_at: "2026-06-01",
    updated_at: "2026-06-02",
    steps: [],
  };
  const store = new AIOperationStore(
    async (path, init) => {
      assert.equal(path, "/assistant/runs");
      assert.equal(init.method, undefined);
      return { items: [chat, job] };
    },
    () => {},
    () => {},
    false,
    true,
  );
  const alerts = (digest = null) =>
    failureKeys(store.alertableOperations, store.failedChats, digest);
  await store.syncTasks();
  const seen = alerts({ id: "brief", state: "partial" });
  assert.equal(seen.length, 3);
  assert.equal(alerts({ id: "brief", state: "failed" }).length, 3);
  assert.equal(alerts({ id: "brief", state: "done" }).length, 2);
  assert(!JSON.stringify([seen, store.snapshot()]).includes("synthetic"));
  store.observeChat({ ...chat, status: "running", updated_at: "2026-06-02" });
  assert.equal(alerts().length, 1);
  store.observeChat({ ...chat, updated_at: "2026-06-03" });
  assert.equal(alerts().filter((v) => !seen.includes(v)).length, 1);
  store.observeChat({
    ...chat,
    id: "turn-two",
    status: "completed",
    updated_at: "2026-06-04",
  });
  job = { ...job, status: "completed", updated_at: "2026-06-03" };
  await store.syncTasks();
  assert.deepEqual(alerts(), []); // older, stale chat response cannot revive a failure
  store.dispose();
});

test("history flags only conversations tied to unread failed chat runs and failed Context steps", () => {
  const batch = {
    id: "task",
    status: "failed",
    updated_at: "2026-06-01",
    conversations: ["unknown-step"],
    steps: [
      { state: "completed", conversation_id: "saved" },
      { state: "failed", conversation_id: "first" },
      { state: "failed" },
      { state: "failed", conversation_id: "second" },
      { state: "failed", conversation_id: "first" },
      { state: "unconfirmed", conversation_id: "unconfirmed" },
    ],
  };
  const chat = {
    id: batch.id,
    updated_at: batch.updated_at,
    conversation_id: "chat",
  };
  const keys = failureKeys([batch], [chat], { id: "brief", state: "partial" });
  const ids = (unread) => unreadFailureConversationIDs([batch], [chat], unread);
  assert.deepEqual(ids(keys), new Set(["first", "second", "chat"]));
  assert.deepEqual(ids(keys.slice(1)), new Set(["chat"]));
  assert.deepEqual(ids(keys.slice(0, 1)), new Set(["first", "second"]));
  assert.deepEqual(ids(keys.slice(2)), new Set());
  assert.deepEqual(ids([]), new Set());
  assert.deepEqual(
    unreadFailureConversationIDs(
      [{ ...batch, status: "running" }],
      [{ ...chat, updated_at: "2026-06-02" }],
      keys,
    ),
    new Set(),
  );
  assert.deepEqual(
    unreadFailureConversationIDs(
      [{ ...batch, updated_at: "2026-06-02" }],
      [],
      keys,
    ),
    new Set(),
  );
});

test("acknowledgements are scoped by account and team, and an old snapshot is not a live failure", () => {
  const keys = ["team:u:t", "team:v:t", "team:u:other", "demo:u:t"].map(
    failureReadKey,
  );
  assert.equal(new Set(keys).size, keys.length);
  assert.deepEqual(readFailureKeys("broken"), []);
  assert.deepEqual(readFailureKeys('[false, "digest:run"]'), ["digest:run"]);
  const store = new AIOperationStore(
    () => {},
    () => {},
    () => {},
    false,
    true,
  );
  store.restore([
    {
      id: "old",
      kind: "organize",
      fingerprint: "old",
      status: "failed",
      started_at: "2026-01-01",
      updated_at: "2026-01-01",
      origin: "/context",
      steps: [],
    },
  ]);
  assert.equal(store.records.length, 1);
  assert.deepEqual(store.alertableOperations, []);
});

test("only an unanswered one-click source uses the Context task recovery path", () => {
  const c = {
    template: { id: "context-one-click" },
    unanswered: { context: { page: "/context" } },
  };
  assert.equal(pendingContextTask(c), true);
  assert.equal(pendingContextTask({ ...c, context_auto: false }), false);
  assert.equal(pendingContextTask({ ...c, template: undefined }), false);
  assert.equal(
    pendingContextTask({
      ...c,
      unanswered: { ...c.unanswered, template_id: "context-one-click" },
    }),
    false,
  );
  assert.equal(pendingContextTask({ ...c, turns: [{}] }), false);
  assert.equal(
    pendingContextTask({ ...c, context_auto: true, unanswered: undefined }),
    false,
  );
  assert.equal(
    pendingContextTask({ context_auto: true, unanswered: {} }),
    true,
  );
  assert.equal(
    chatFailureMessage("result_too_large"),
    "查询结果过大，请缩小项目或时间范围",
  );
});

test("context history fetches just the original batch without resuming or matching another source", async () => {
  const c = { id: "source-two", context_task: { id: "batch", step_index: 1 } };
  const batch = {
    id: "batch",
    kind: "context",
    status: "failed",
    steps: [
      { conversation_id: "source-one", results: ["saved"], state: "completed" },
      { results: [], state: "failed" },
    ],
  };
  const calls = [];
  const store = new AIOperationStore(
    async (path, init) => {
      calls.push([path, init.method ?? "GET"]);
      return batch;
    },
    () => {},
    () => assert.fail("opening a task must not change business data"),
    false,
    true,
  );
  assert.equal(await store.loadOperation("batch"), true);
  assert.deepEqual(calls, [["/assistant/runs/batch", "GET"]]);
  assert.equal(store.records[0].saved, 1);
  assert.equal(conversationStep(store.records[0], c), 1);
  assert.equal(conversationStep({ ...batch, id: "other" }, c), -1);
  assert.equal(conversationStep(batch, { id: c.id }), -1);
  batch.steps[1].conversation_id = "another-attempt";
  assert.equal(conversationStep(batch, c), -1);
  batch.steps[1].conversation_id = c.id;
  assert.equal(conversationStep(batch, { id: c.id }), 1);
  assert.equal(await store.loadOperation("different-id"), false);
  batch.kind = "chat";
  assert.equal(await store.loadOperation("batch"), false);
  assert.equal(store.records.length, 1);
});
const input = {
  scope: { mode: "organize" },
  contextIDs: ["one", "two"],
  configID: "config",
  locale: "en",
  origin: "/context/?filters=1",
};
const entry = (id) => ({ id, state: "active", needs_review: false });
const response = (id, extras = {}) => ({
  items: [entry(id)],
  errors: [],
  reply: "Synthetic result",
  conversation_id: "conversation-" + id,
  ...extras,
});
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};
async function settle(s, id) {
  for (let i = 0; i < 50; i++) {
    await new Promise((r) => setImmediate(r));
    if (!s.runtimes.get(id)?.executing) return;
  }
  throw Error("operation did not settle");
}
test("operations deduplicate active clicks and continue across view changes", async () => {
  const gate = deferred(),
    calls = [];
  let changed = 0;
  const s = new AIOperationStore(
    async (_path, opts) => {
      const body = JSON.parse(opts.body);
      calls.push(body);
      return calls.length === 1 ? gate.promise : response("two");
    },
    () => changed++,
    () => {},
  );
  const id = s.start({
    ...input,
    origin: "/context/?filters=1&token=synthetic-secret",
  });
  assert.equal(s.records[0].origin, "/context/?filters=1");
  assert(!JSON.stringify(s.snapshot()).includes("synthetic-secret"));
  assert.equal(s.start({ ...input, locale: "zh-CN" }), id);
  assert.equal(s.start({ ...input, contextIDs: ["two", "one"] }), id);
  assert.equal(s.records[0].status, "running");
  assert.equal(s.records[0].total, 2);
  s.changed = () => {};
  gate.resolve(response("one"));
  await settle(s, id);
  assert.equal(calls.length, 2);
  assert.equal(s.records[0].status, "completed");
  assert.deepEqual(s.records[0].results, ["one", "two"]);
  assert.equal(s.records[0].completed, 2);
  assert(changed > 0);
});
test("stop lets the current request finish and resume processes only remaining documents", async () => {
  const gate = deferred(),
    calls = [];
  const s = new AIOperationStore(
    async (_, o) => {
      calls.push(JSON.parse(o.body));
      return calls.length === 1 ? gate.promise : response("two");
    },
    () => {},
    () => {},
  );
  const id = s.start(input);
  s.stop(id);
  assert.equal(s.records[0].status, "stopping");
  gate.resolve(response("one"));
  await settle(s, id);
  assert.equal(calls.length, 1);
  assert.equal(s.records[0].status, "stopped");
  assert.equal(s.records[0].saved, 1);
  s.retry(id);
  await settle(s, id);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].source_id, "two");
  assert.equal(s.records[0].status, "completed");
});
test("uncertain transport retries preserve exact request identity and retain partial output", async () => {
  const calls = [];
  let n = 0;
  const s = new AIOperationStore(
    async (_, o) => {
      calls.push(o.body);
      if (++n === 1) throw Error("synthetic lost response");
      if (n === 2)
        throw Object.assign(Error("request still processing"), { status: 409 });
      return response("one");
    },
    () => {},
    () => {},
  );
  const id = s.start({ ...input, contextIDs: ["one"] });
  await settle(s, id);
  assert.equal(s.records[0].status, "failed");
  s.retry(id);
  await settle(s, id);
  assert.equal(calls[0], calls[1]);
  s.retry(id);
  await settle(s, id);
  assert.equal(calls[1], calls[2]);
  assert.equal(s.records[0].saved, 1);
  const errors = [];
  const s2 = new AIOperationStore(
    async (_, o) => {
      errors.push(JSON.parse(o.body));
      return response("one", {
        errors: errors.length === 1 ? ["synthetic partial failure"] : [],
      });
    },
    () => {},
    () => {},
  );
  const id2 = s2.start({ ...input, contextIDs: ["one"] });
  await settle(s2, id2);
  assert.equal(s2.records[0].saved, 1);
  assert.equal(s2.records[0].status, "failed");
  s2.retry(id2);
  await settle(s2, id2);
  assert.notEqual(errors[0].request_id, errors[1].request_id);
  assert.equal(s2.records[0].saved, 1);
});
test("a failed directory read is retried without widening to an unscoped write", async () => {
  let reads = 0;
  const writes = [];
  const s = new AIOperationStore(
    async (path, o) => {
      if (path.startsWith("/context-tree")) {
        if (++reads === 1) throw Error("synthetic directory outage");
        return { items: [{ id: "one", state: "active" }] };
      }
      writes.push(JSON.parse(o.body));
      return response("one");
    },
    () => {},
    () => {},
  );
  const id = s.start({ ...input, contextIDs: undefined });
  await settle(s, id);
  s.retry(id);
  await settle(s, id);
  assert.equal(reads, 2);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].source_id, "one");
});
test("scope disposal stops follow-up writes; refresh restores unknown state without automatic execution", async () => {
  const gate = deferred();
  let calls = 0,
    saved = 0;
  const s = new AIOperationStore(
    async () => {
      calls++;
      return gate.promise;
    },
    () => {},
    () => {},
  );
  const id = s.start({ ...input, onSaved: () => saved++ });
  const snapshot = s.snapshot();
  assert(!JSON.stringify(snapshot).includes("Synthetic result"));
  s.dispose();
  gate.resolve(response("one"));
  await settle(s, id);
  assert.equal(calls, 1);
  assert.equal(saved, 0);
  const fresh = new AIOperationStore(
    async () => {
      throw Error("must not run");
    },
    () => {},
    () => {},
  );
  fresh.restore(snapshot);
  assert.equal(fresh.records[0].status, "unconfirmed");
  fresh.retry(id);
  assert.equal(fresh.runtimes.size, 0);
  assert.equal(fresh.records[0].error, "");
  fresh.restore([
    { ...snapshot[0], origin: "//outside.invalid" },
    { ...snapshot[0], origin: "/\\outside.invalid" },
  ]);
  assert.equal(fresh.records.length, 0);
});

test("explicit item errors retain partial saves, continue the batch and retry only failed sources", async () => {
  const gate = deferred();
  let calls = 0;
  const s = new AIOperationStore(
    async (_path, opts) => {
      const body = JSON.parse(opts.body);
      calls++;
      if (calls === 1) return gate.promise;
      if (calls === 2)
        return response("two", {
          errors: ["synthetic private failure", "synthetic private failure"],
        });
      if (calls === 4) assert.equal(body.source_id, "two");
      return response(body.source_id);
    },
    () => {},
    () => {},
  );
  const id = s.start({ ...input, contextIDs: ["one", "two", "three"] });
  assert.deepEqual(
    s.records[0].steps.map((v) => v.state),
    ["running", "pending", "pending"],
  );
  gate.resolve(response("one"));
  await settle(s, id);
  let v = s.records[0];
  assert.deepEqual(
    v.steps.map((x) => x.state),
    ["completed", "failed", "completed"],
  );
  assert.equal(v.completed, 2);
  assert.equal(v.saved, 3);
  assert.deepEqual(v.steps[1].results, ["two"]);
  assert.equal(v.steps[1].error, "synthetic private failure");
  assert(!JSON.stringify(s.snapshot()).includes("synthetic private failure"));
  s.retry(id);
  await settle(s, id);
  v = s.records[0];
  assert.equal(calls, 4);
  assert.equal(v.saved, 3);
  assert.deepEqual(
    v.steps.map((x) => x.state),
    ["completed", "completed", "completed"],
  );
  assert.deepEqual(v.steps[1].results, ["two"]);
});
test("refresh strips item titles and errors and marks in-flight items unconfirmed", async () => {
  const gate = deferred();
  const s = new AIOperationStore(
    async (path) =>
      path.startsWith("/context-tree")
        ? { items: [{ id: "one", title: "private subject", state: "active" }] }
        : gate.promise,
    () => {},
    () => {},
  );
  const id = s.start({ ...input, contextIDs: undefined });
  await new Promise((r) => setImmediate(r));
  assert.equal(s.records[0].steps[0].title, "private subject");
  const snapshot = s.snapshot();
  assert(!JSON.stringify(snapshot).includes("private subject"));
  const fresh = new AIOperationStore(
    async () => {
      throw Error("must not restart");
    },
    () => {},
    () => {},
  );
  fresh.restore(snapshot);
  assert.equal(fresh.records[0].steps[0].state, "unconfirmed");
  assert.equal(fresh.records[0].steps[0].title, "");
  assert.equal(fresh.runtimes.size, 0);
  s.dispose();
  gate.resolve(response("one"));
  await settle(s, id);
});

test("planning is read-only and confirmed execution keeps its original source list", async () => {
  const reads = [],
    writes = [];
  const client = async (path, options) => {
    if (path.startsWith("/context-tree")) {
      reads.push(path);
      return {
        items: [
          { id: "one", title: "First", state: "active" },
          { id: "old", state: "archived" },
        ],
      };
    }
    writes.push(JSON.parse(options.body));
    return response("one");
  };
  const plan = await planContextSources(client, {
    scope: { project: "project", mode: "extract" },
  });
  assert.equal(writes.length, 0);
  assert.equal(plan.sources.length, 1);
  assert.equal(plan.titles.one, "First");
  const s = new AIOperationStore(
    client,
    () => {},
    () => {},
  );
  const id = s.start({
    ...input,
    contextIDs: undefined,
    plannedSources: plan.sources,
    contextTitles: plan.titles,
  });
  plan.sources.push({ source_kind: "context", source_id: "added-later" });
  await settle(s, id);
  assert.equal(reads.length, 1);
  assert.deepEqual(
    writes.map((v) => v.source_id),
    ["one"],
  );
  assert.equal(s.records[0].steps[0].title, "First");
});
test("preview scopes history, keeps empty selections empty and never writes", async () => {
  const seen = [];
  const client = async (path, options) => {
    assert.equal(options, undefined);
    const u = new URL(path, "http://offline.local");
    seen.push(u);
    return { items: [], skipped: 3, total: 0 };
  };
  for (const mode of ["incremental", "history", "existing"]) {
    const page = await previewExtraction(
      client,
      { project: "p", domain: "d", member: "m" },
      {
        mode,
        from: "2026-12-01",
        to: "2026-12-13",
        timezone: "Asia/Shanghai",
        offset: 20,
      },
    );
    assert.deepEqual(page.items, []);
  }
  assert.equal(seen[0].pathname, "/assistant/context-plan");
  assert.equal(seen[0].searchParams.has("from"), false);
  assert.equal(seen[1].searchParams.get("from"), "2026-12-01");
  assert.equal(seen[1].searchParams.get("timezone"), "Asia/Shanghai");
  assert.equal(seen[1].searchParams.get("offset"), "20");
  assert.equal(seen[2].pathname, "/context-tree");
  for (const u of seen) assert.equal(u.searchParams.get("member"), "m");
});
test("single-owner requests run serially, queued cancellation and retry keep pinned revisions", async () => {
  const gate = deferred(),
    calls = [];
  const s = new AIOperationStore(
    async (_, o) => {
      const body = JSON.parse(o.body);
      calls.push(body);
      if (calls.length === 1) return gate.promise;
      return response(body.source_id);
    },
    () => {},
    () => {},
  );
  const add = (source_id) =>
    s.start({
      ...input,
      contextIDs: undefined,
      scope: { source_id, source_kind: "todo", source_revision: "8" },
    });
  const one = add("a"),
    two = add("b"),
    three = add("c");
  assert.equal(calls.length, 1);
  s.stop(two);
  assert.equal(s.records.find((v) => v.id === two).status, "stopped");
  gate.resolve(response("a"));
  await settle(s, one);
  await settle(s, three);
  s.retry(two);
  await settle(s, two);
  assert.deepEqual(
    calls.map((x) => x.source_id),
    ["a", "c", "b"],
  );
  assert.ok(calls.every((x) => x.source_revision === "8"));
});

test("stale previews require a fresh selection, recoverable failures still retry alone", async () => {
  const calls = [];
  const store = new AIOperationStore(
    async (_, options) => {
      const { source_id: id } = JSON.parse(options.body);
      calls.push(id);
      if (id === "one")
        return response(id, { replan: true, items: [], errors: ["changed"] });
      if (calls.length === 2)
        return response(id, { items: [], errors: ["update failed"] });
      return response(id);
    },
    () => {},
    () => {},
  );
  const id = store.start(input);
  await settle(store, id);
  store.retry(id);
  await settle(store, id);
  assert.deepEqual(calls, ["one", "two", "two"]);
  assert.equal(store.records[0].saved, 1);
  assert.equal(store.records[0].steps[0].replan, true);
  assert(!store.runtimes.has(id));
  assert(!JSON.stringify(store.snapshot()).includes("Synthetic result"));
});

test("select all pins the entire filtered snapshot and rejects overlapping or changed pages", async () => {
  const seen = [];
  const items = Array.from({ length: 137 }, (_, i) => ({
    kind: "report",
    id: String(i),
    title: "Synthetic " + i,
    revision: "7",
    covered: true,
  }));
  const scope = { project: "p", domain: "d", member: "m" };
  const query = {
    mode: "history",
    coverage: "covered",
    kind: "report",
    q: "Synthetic",
    from: "2026-12-01",
    to: "2026-12-13",
    timezone: "UTC",
    offset: 20,
    limit: 20,
  };
  let change = "";
  const client = async (path) => {
    const q = new URL(path, "https://offline.invalid").searchParams;
    for (const key of [
      "project",
      "domain",
      "member",
      "mode",
      "kind",
      "q",
      "coverage",
      "from",
      "to",
      "timezone",
    ])
      assert.equal(q.get(key), { ...scope, ...query }[key]);
    let offset = Number(q.get("offset"));
    seen.push([offset, Number(q.get("limit"))]);
    if (change === "overlap" && offset === 100) offset = 0;
    return {
      items: items.slice(offset, offset + Number(q.get("limit"))),
      total: items.length,
      skipped: 0,
      snapshot: change === "mutated" && offset === 100 ? "B" : "A",
    };
  };
  const page = await previewExtraction(client, scope, query);
  const ctrl = new AbortController();
  const collect = () =>
    allExtractionRows(client, scope, query, page, ctrl.signal);
  const all = await collect();
  assert.deepEqual(seen, [
    [20, 20],
    [0, 100],
    [100, 100],
  ]);
  assert.equal(all.size, 137);
  assert.equal(all.get("report:136").revision, "7");
  for (change of ["overlap", "mutated"])
    await assert.rejects(collect, /来源已变化/);
  ctrl.abort();
  const count = seen.length;
  await assert.rejects(collect, { name: "AbortError" });
  assert.equal(seen.length, count);
});

test("local pre-admission throttling waits once with the original ID and can be stopped", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const stop of [false, true]) {
    const calls = [];
    const s = new AIOperationStore(
      async (_, options) => {
        calls.push(JSON.parse(options.body).request_id);
        if (calls.length === 1)
          throw Object.assign(new Error("模型请求过于频繁，请一分钟后再试"), {
            status: 429,
          });
        return response("ok");
      },
      () => {},
      () => {},
    );
    const id = s.start({ ...input, contextIDs: ["one"] });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(s.records[0].rateLimited, true);
    if (stop) s.stop(id);
    t.mock.timers.tick(59_999);
    assert.equal(calls.length, 1);
    t.mock.timers.tick(1);
    await settle(s, id);
    assert.equal(s.records[0].status, stop ? "stopped" : "completed");
    assert.equal(calls.length, stop ? 1 : 2);
    assert.equal(new Set(calls).size, 1);
  }
});

test("the current failed source title follows visibility without persisting or changing run time", async () => {
  const step = {
    source_kind: "context", source_id: "doc", title: "Private label",
    state: "failed", results: [], error: "Context 或来源已更新，请重新读取",
  };
  const task = {
    id: "job", kind: "context", status: "failed",
    started_at: "2026-01-02", updated_at: "2026-01-02", steps: [step],
  };
  let online = false;
  const store = new AIOperationStore(async () => {
    if (!online) throw Error("offline");
    return { items: [task] };
  }, () => {}, () => {}, false, true);
  assert.equal(store.listState, "loading");
  await assert.rejects(store.syncTasks(), /offline/);
  assert.equal(store.listState, "error");
  online = true;
  await store.syncTasks();
  assert.equal(store.listState, "ready");
  assert.equal(store.records[0].steps[0].title, step.title);
  assert(!JSON.stringify(store.snapshot()).includes(step.title));
  step.title = "Updated label";
  await store.syncTasks();
  assert.equal(store.records[0].steps[0].title, step.title);
  delete step.title;
  await store.syncTasks();
  assert.equal(store.records[0].steps[0].title, "");
  store.dispose();
});

test("brief diagnostics report only the affected module and safe failure code", () => {
  const run = {
    id: "sensitive", modules: ["context","todo"], state: "partial", done: 2,
    failed: ["todo"], batches: [{ module: "todo", state: "failed", error: "timeout" }],
  };
  const diagnostic = JSON.parse(digestTaskDiagnostic(run));
  assert.equal(diagnostic.failure, "timeout");
  assert.equal(diagnostic.module, "todo");
  run.batches[0].module = run.batches[0].error = "sensitive";
  assert(!digestTaskDiagnostic(run).includes("sensitive"));
});

test("background extraction submits once and resumes unfinished server work after reload", async () => {
  let task,
    posts = 0;
  const client = async (path, opts) => {
    if (path === "/assistant/runs" && opts.method === "POST") {
      posts++;
      const { id, sources } = JSON.parse(opts.body);
      assert.deepEqual(
        sources.map((s) => s.source_id),
        ["one", "two"],
      );
      task = {
        id,
        kind: "context",
        status: "queued",
        started_at: "2026-01-01",
        updated_at: "2026-01-01",
        organize: true,
        steps: sources.map((s) => ({
          source_kind: s.source_kind,
          source_id: s.source_id,
          state: "pending",
          error: "",
          results: [],
          review: 0,
        })),
      };
      return task;
    }
    if (path === "/assistant/runs") return { items: [task] };
    if (path.endsWith("/resume"))
      return { ...task, updated_at: "2026-01-03", status: "running" };
    assert.fail(path);
  };
  const create = () =>
    new AIOperationStore(
      client,
      () => {},
      () => {},
      false,
      true,
    );
  const first = create(),
    id = first.start(input);
  await settle(first, id);
  assert(first.watching);
  const snapshot = first.snapshot();
  first.dispose();
  task = {
    ...task,
    updated_at: "2026-01-02",
    status: "stopped",
    tokens: 71,
    steps: [
      { ...task.steps[0], state: "completed", results: ["one"] },
      task.steps[1],
    ],
  };
  const next = create();
  next.restore(snapshot);
  await next.syncTasks();
  assert.equal(next.records[0].saved, 1);
  assert(next.canRetry(id));
  next.retry(id);
  await settle(next, id);
  assert.equal(next.records[0].status, "running");
  await next.syncTasks();
  assert.equal(next.records[0].status, "running");
  assert.equal(posts, 1);
  next.dispose();
});

test("Context diagnostics keep original step numbers, partial saves and batch tool failures", () => {
  const job = {
    kind: "extract",
    origin: "/context/?project=private",
    status: "failed",
    error: "来源已更新，请刷新原页面并重新选择",
    total: 3,
    completed: 1,
    saved: 2,
    review: 1,
    tokens: 300,
    steps: [
      { state: "completed", source_kind: "context", results: ["private"] },
      {
        state: "failed",
        source_kind: "report",
        error: chatFailureMessage("output_length"),
        results: ["private"],
        review: 1,
      },
      {
        state: "failed",
        source_kind: "todo",
        error: "来源已更新，请刷新原页面并重新选择",
        results: [],
        replan: true,
      },
    ],
    events: [
      { phase: "tool", tool: "read_todo", state: "read" },
      { phase: "tool", tool: "read_report", state: "failed", reason: "forbidden" },
    ],
  };
  const batch = JSON.parse(operationDiagnostic(job));
  assert.equal(batch.schema, "coflow.operation.v1");
  assert.equal(batch.origin, "context");
  assert.equal(batch.failure, "source_changed");
  assert.equal(batch.total, 3);
  assert.equal(batch.completed, 1);
  assert.equal(batch.failed, 2);
  assert.equal(batch.saved, 2);
  assert.equal(batch.review, 1);
  assert.equal(batch.toolFailures, 1);
  assert.deepEqual(batch.tools, [{ tool: "read_report", reason: "forbidden" }]);
  assert.deepEqual(batch.steps, [
    { number: 2, source: "report", state: "failed", failure: "output_length", replan: false, saved: 1, review: 1 },
    { number: 3, source: "todo", state: "failed", failure: "source_changed", replan: true, saved: 0 },
  ]);
  const single = JSON.parse(operationDiagnostic(job, 1));
  assert.deepEqual(single.steps, [batch.steps[0]]);
  assert.equal(single.failure, undefined);
  assert.deepEqual(JSON.parse(operationDiagnostic(job, 0)).steps, []);
  const noReason = { ...job.steps[1], error: undefined };
  const sole = { ...job, steps: [noReason], total: 1 };
  assert.equal(JSON.parse(operationDiagnostic(sole, 0)).steps[0].failure, "source_changed");
  const mixed = { ...job, steps: [noReason, ...job.steps.slice(1)] };
  assert.equal(JSON.parse(operationDiagnostic(mixed, 0)).steps[0].failure, "unknown");
});

test("Context task receipts distinguish draft and model errors without guessing legacy causes", () => {
  const failures = [
    ["模型工具调用 ID 无效", "tool_call_id_invalid"],
    ["模型工具参数过长", "tool_arguments_too_large"],
    ["模型工具参数无效", "invalid_response"],
    ["类型、可见范围或状态无效", "invalid_input"],
    ["Context 类型缺失或无效", "context_kind_invalid"],
    ["Context 可见范围缺失或无效", "context_visibility_invalid"],
    ["Context 正文超过 20000 字节", "context_body_too_large"],
    ["Context 类型缺失或无效 private", "unknown"],
  ];
  const steps = failures.map(([error]) => ({ source_kind: "context", state: "failed", error }));
  const raw = operationDiagnostic({ kind: "organize", origin: "/context", steps });
  assert.deepEqual(JSON.parse(raw).steps.map(s => s.failure), failures.map(([, code]) => code));
  assert.doesNotMatch(raw, /private|模型|Context/);
});

test("diagnostic copies allow only known categories and counts, even with untrusted fields", () => {
  const secret = "private";
  const job = {
    id: secret, title: secret, kind: secret, status: secret, reply: secret,
    started_at: secret, fingerprint: secret, conversations: [secret],
    origin: "/todo/?project=private#private", error: secret,
    total: secret, completed: -1, saved: 1.5, review: {}, tokens: secret,
    steps: [{
      title: secret, source_id: secret, source_kind: secret, state: "failed",
      conversation_id: secret, reply: secret, replan: secret, review: secret,
      results: [secret], error: "模型服务返回 HTTP 429，private",
    }],
    events: [
      { state: "failed", tool: secret, reason: secret, arguments: secret },
      { state: "failed", tool: "constructor", reason: "__proto__" },
    ],
  };
  for (const raw of [operationDiagnostic(job), operationDiagnostic(job, 0)]) {
    assert.doesNotMatch(raw, /private|constructor|__proto__|模型/);
    const report = JSON.parse(raw);
    assert.equal(report.origin, "todo");
    assert.equal(report.kind, "unknown");
    assert.equal(report.status, "unknown");
    assert.equal(report.steps[0].failure, "http_429");
    assert.equal(report.steps[0].source, "unknown");
    assert.equal(report.steps[0].replan, false);
    assert.equal(report.steps[0].review, undefined);
    assert.equal(report.toolFailures, 2);
    assert(report.tools.every((v) => v.tool === "unknown" && v.reason === "unknown"));
    for (const k of ["total", "completed", "saved", "review", "tokens"])
      assert.equal(report[k], undefined);
  }
  const chat = { ...job, updated_at: secret, conversation_id: secret };
  assert.deepEqual(JSON.parse(chatTaskDiagnostic(chat)), {
    schema: "coflow.operation.v1", kind: "chat", origin: "assistant",
    status: "failed", failure: "unknown",
  });
  for (const error of ["team_budget", chatFailureMessage("team_budget")])
    assert.equal(JSON.parse(chatTaskDiagnostic({ ...chat, error })).failure, "team_budget");
});

test("large failure summaries stay bounded without renumbering a later selection", () => {
  const job = {
    origin: "/?report=private",
    steps: Array.from({ length: 80 }, () => ({ state: "failed", source_kind: "calendar" })),
    events: Array.from({ length: 8 }, () => ({ state: "failed", tool: "read_calendar" })),
  };
  const report = JSON.parse(operationDiagnostic(job));
  assert.equal(report.origin, "timeline");
  assert.equal(report.steps.length + report.omitted, 80);
  assert.equal(report.toolFailures, 8);
  assert.equal(report.tools.length, 5);
  const selected = JSON.parse(operationDiagnostic(job, 79));
  assert.equal(selected.steps.length, 1);
  assert.equal(selected.steps[0].number, 80);
  assert.equal(selected.omitted, undefined);
});
