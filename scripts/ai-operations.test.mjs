import test from "node:test";
import assert from "node:assert/strict";
import {
  AIOperationStore,
  planContextSources,
  previewExtraction,
  allExtractionRows,
} from "../apps/web/lib/ai-operations.ts";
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
