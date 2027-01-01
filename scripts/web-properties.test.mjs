import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import test from "node:test";
import { activityGroups, activityHref, activityTitle } from "../apps/web/lib/activity.ts";
import { AIOperationStore, allExtractionRows, failureKeys, unreadFailureConversationIDs } from "../apps/web/lib/ai-operations.ts";
import { runDiagnostics } from "../apps/web/lib/assistant-diagnostics.ts";
import { consumeAssistantStream, receiveAssistantTurn } from "../apps/web/lib/assistant-stream.ts";
import { addDays, civilBounds, civilDay, ganttLanes, localTime, onDay, wallTimeCandidates } from "../apps/web/lib/calendar.ts";
import { weekSegments } from "../apps/web/lib/calendar-week.ts";
import { translate } from "../apps/web/lib/i18n/core.ts";
import { trend } from "../apps/web/lib/milestone.ts";
import { operationDiagnostic } from "../apps/web/lib/operation-diagnostic.ts";
import { ReadCache, readKey } from "../apps/web/lib/read-cache.ts";
import { readSharedFilters, restoreSharedFilters, sharedFilterURL } from "../apps/web/lib/shared-filters.ts";
import { repeatDates } from "../apps/web/lib/task-dates.ts";
import { loadTodoPages } from "../apps/web/lib/todo-loader.ts";

// Each case gets its own seed. Replay a failure with WEB_PROPERTY_SEED=<seed>.
const range = n => Array.from({ length: n }, (_, i) => i);
function property(name, check) {
  test(name, async () => {
    const replay = process.env.WEB_PROPERTY_SEED;
    for (const seed of replay ? [Number(replay)] : range(64).map(i => (0xc0f10 + Math.imul(i, 0x9e3779b9)) >>> 0)) {
      let x = seed;
      const pick = n => Math.floor(n * ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 2 ** 32));
      try {
        await check(pick);
      } catch (cause) {
        throw new Error(`${name} (WEB_PROPERTY_SEED=${seed})`, { cause });
      }
    }
  });
}

property("Context retries skip completed and replan-only sources, even after partial success", async pick => {
  const sources = range(3 + pick(15)).map(i => "source-" + i);
  const outcomes = sources.map((_, i) => i < 3 ? i : pick(3)); // saved, retry, replan
  const calls = [];
  const client = async (_, init) => {
    const { source_id } = JSON.parse(init.body);
    const outcome = calls.includes(source_id) ? 0 : outcomes[sources.indexOf(source_id)];
    calls.push(source_id);
    return { items: outcome === 1 ? [] : [{ id: source_id }], errors: outcome ? ["error"] : [], replan: outcome === 2, reply: "" };
  };
  const store = new AIOperationStore(client, () => {}, () => {});
  const id = store.start({ contextIDs: sources, scope: {}, origin: "/context", configID: "mock" });
  await setImmediate();
  assert.equal(store.records[0].completed, outcomes.filter(o => o === 0).length);
  assert.equal(store.canRetry(id), true);
  store.retry(id);
  await setImmediate();
  assert.deepEqual(calls, [...sources, ...sources.filter((_, i) => outcomes[i] === 1)]);
  assert.equal(store.records[0].saved, sources.length);
  assert.equal(store.records[0].completed, outcomes.filter(o => o !== 2).length);
  assert.equal(store.canRetry(id), false);
  store.dispose();
});

property("Out-of-order task polls keep the newest attempt and flag only its failing conversations", async pick => {
  const order = range(6);
  for (let i = order.length - 1; i > 0; i--) {
    const j = pick(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  const failures = order.map(() => !!pick(2));
  const steps = range(2 + pick(12)).map(i => ({
    state: pick(2) ? "failed" : "completed", source_id: String(i), results: [], conversation_id: "step-" + i,
  }));
  let items;
  const store = new AIOperationStore(async () => ({ items }), () => {}, () => {}, false, true);
  for (const i of order) {
    const updated_at = `2030-01-01T00:00:00.123${i}00Z`;
    const status = failures[i] ? "failed" : "completed";
    items = [{ kind: "chat", id: "chat", conversation_id: "thread", updated_at, status },
      { kind: "context", id: "job", updated_at, status, steps: failures[i] ? steps : steps.map(s => ({ ...s, state: "completed" })) }];
    await store.syncTasks();
  }
  const { alertableOperations, failedChats } = store;
  const keys = failureKeys(alertableOperations, failedChats, null);
  assert.equal(alertableOperations[0].updated_at, "2030-01-01T00:00:00.123500Z");
  assert.equal(keys.length, failures.at(-1) ? 2 : 0);
  const ids = unreadFailureConversationIDs(alertableOperations, failedChats, keys);
  assert.deepEqual(ids, new Set(failures.at(-1) ? ["thread", ...steps.filter(s => s.state === "failed").map(s => s.conversation_id)] : []));
  store.dispose();
});

property("A dropped AI reply recovers only the same stored request without a second submission", async pick => {
  const input = { message: "Draft", request_id: "r", conversation_id: "c", config_id: "m" };
  const turn = { request_id: "r", user: "Draft" };
  const saved = { id: "c", config_id: "m", turns: [turn] };
  const mismatch = pick(5);
  if (mismatch) (mismatch < 3 ? turn : saved)[["", "user", "request_id", "id", "config_id"][mismatch]] = "other";
  let calls = 0;
  const reply = receiveAssistantTurn(input, new AbortController().signal,
    async () => { calls++; throw new TypeError("offline"); }, async () => saved);
  if (mismatch) await assert.rejects(reply, /模型流已中断/);
  else assert.equal((await reply).turn, turn);
  assert.equal(calls, 1);
});

property("Stream text and progress survive arbitrary UTF-8 and CRLF chunk boundaries", async pick => {
  const newline = pick(2) ? "\r\n" : "\n";
  const delta = "🚲 开发中\n**测试**";
  const events = [["delta", { text: delta }], ["progress", { phase: "model", count: 2 }], ["done", { conversation_id: "c", turn: { reply: delta } }]];
  const payload = events.map(([kind, body]) => `event: ${kind}${newline}data: ${JSON.stringify(body)}${newline}${newline}`).join("");
  const bytes = new TextEncoder().encode(payload);
  const stream = new ReadableStream({ start(controller) {
    for (let i = 0; i < bytes.length;) {
      const next = i + 1 + pick(17);
      controller.enqueue(bytes.slice(i, next));
      i = next;
    }
    controller.close();
  }});
  const seen = [];
  const result = await consumeAssistantStream(stream, s => seen.push(s), p => seen.push(p.count));
  assert.deepEqual(seen, [delta, 2]);
  assert.equal(result.turn.reply, delta);
});

property("Diagnostics keep approved failure reasons and counts, never copied bodies or identifiers", pick => {
  const privateValue = "private-" + pick(100000);
  const events = range(1 + pick(30)).map(() => ({
    phase: "tool", tool: pick(2) ? "propose_context" : privateValue, state: "failed",
    reason: pick(2) ? "context_visibility_invalid" : privateValue, arguments: privateValue,
  }));
  const chat = runDiagnostics({ number: 1, events, failure: privateValue });
  const task = operationDiagnostic({ origin: "/context?q=" + privateValue, events, steps: [
    { state: "failed", error: privateValue, title: privateValue, source_id: privateValue },
  ]});
  assert(!JSON.stringify([chat, task]).includes(privateValue));
  assert.equal(chat.toolFailures, events.length);
  assert.deepEqual(chat.steps.map(s => s.reason), events.map(e => e.reason === privateValue ? "unknown" : e.reason));
  assert.deepEqual(JSON.parse(task).tools, chat.steps.slice(-5).map(({ tool, reason }) => ({ tool, reason })));
});

property("Selecting all extraction sources rejects duplicated or drifting pages", async pick => {
  const items = range(101 + pick(130)).map(i => ({ kind: "report", id: String(i) }));
  const page = { snapshot: "v1", total: items.length, items: items.slice(0, 20) };
  const drift = pick(3);
  const selected = allExtractionRows(async path => {
    const offset = Number(new URL(path, "https://example.test").searchParams.get("offset"));
    const chunk = items.slice(offset, offset + 100);
    if (offset && drift === 1) chunk[0] = items[0];
    return { ...page, items: chunk, snapshot: offset && drift === 2 ? "v2" : "v1" };
  }, {}, { mode: "incremental", offset: 0 }, page, new AbortController().signal);
  if (drift) await assert.rejects(selected, /来源已变化/);
  else assert.deepEqual([...(await selected).values()], items);
});

const text = pick => range(2 + pick(7)).map(() => ["x", "?", "/", "設", "#", "=", " ", "+", "&", "%", "🗓️"][pick(11)]).join("");

property("Legacy notifications retain names and unknown placeholders verbatim across locales", pick => {
  const literal = text(pick) + ["{constructor}", "{toString}", "{__proto__}", "{0}"][pick(4)];
  assert.equal(translate("en", "新评论：" + literal), "New comment: " + literal);
  assert.equal(translate("en", "Synthetic " + literal), "Synthetic " + literal);
  assert.equal(translate("zh-CN", "新评论：" + literal), "新评论：" + literal);
});

property("Activity groups preserve edit order, authors, subjects, location and five-minute windows", pick => {
  let at = Date.UTC(2030, 1, 1);
  const entries = range(25).map(i => ({
    kind: "report", action: "report-edit", id: String(i), title: "上报进展：" + text(pick),
    actor_id: String(pick(2)), project_id: String(pick(2)), report_id: String(pick(2)),
    created_at: new Date(at -= pick(360000)).toISOString(),
  }));
  const groups = activityGroups(entries);
  assert.deepEqual(groups.flat(), entries);
  for (const group of groups) {
    const first = group[0];
    for (const e of group) {
      assert.deepEqual(activityTitle(e), { label: "编辑简报", subject: e.title });
      assert.equal(e.actor_id, first.actor_id);
      assert.equal(e.project_id, first.project_id);
      assert.equal(activityHref(e), activityHref(first));
      assert(Date.parse(first.created_at) - Date.parse(e.created_at) <= 300000);
    }
  }
});

property("Shared filters survive navigation, reset stale Data pages and stay within their team", pick => {
  const scope = { project: text(pick), member: text(pick), domain: text(pick) };
  const url = new URL(sharedFilterURL("/statistics?group=before&offset=8&revision=1#chart", scope), "https://example.test");
  assert.deepEqual(readSharedFilters(url.searchParams), scope);
  for (const key of ["offset", "revision", "group"]) assert(!url.searchParams.has(key));
  assert.equal(url.hash, "#chart");
  const saved = { project: "later", member: "", domain: "" };
  assert.deepEqual(restoreSharedFilters("new", "old", saved, scope), saved);
  assert.deepEqual(restoreSharedFilters("same", "same", saved, scope), scope);
});

property("Read keys normalize encoding while keeping the full search value", pick => {
  const q = text(pick) + "?after";
  const encoded = encodeURIComponent(q);
  const key = readKey("/todos?a=1&q=" + encoded);
  assert.equal(readKey("/todos?q=" + encoded.replaceAll("%3F", "?") + "&a=1"), key);
  assert.notEqual(key, readKey("/todos?a=1&q=" + encoded + "2"));
});

property("Concurrent reads never warm another team or a later session of the same member", async pick => {
  const cache = new ReadCache();
  cache.setScope("a");
  const pending = Promise.withResolvers();
  let calls = 0;
  const old = range(2 + pick(6)).map(() => cache.read("k", () => { calls++; return pending.promise; }));
  assert.equal(calls, 1);
  for (const scope of [pick(2) ? "b" : null, pick(2) ? "a" : "c"]) cache.setScope(scope);
  const current = await cache.read("k", async () => ({ data: ["fresh"] }));
  current.data.length = 0;
  pending.resolve({ data: ["old"] });
  await Promise.all(old.map(p => assert.rejects(p, /请求身份已变化/)));
  assert.deepEqual(cache.peek("k"), { data: ["fresh"] });
});

property("Todo pagination preserves reserved characters and rejects cycles instead of partial success", async pick => {
  const q = text(pick), count = 2 + pick(12), cycle = !!pick(2);
  const cursors = range(count).map(i => text(pick) + i);
  let i = 0;
  const tasks = loadTodoPages(async path => {
    const params = new URL(path, "https://example.test").searchParams;
    assert.equal(params.get("q"), q);
    assert.equal(params.get("cursor"), i ? cursors[i - 1] : null);
    assert(i < count);
    const next = i + 1 === count ? (cycle ? cursors[pick(i)] : "") : cursors[i];
    return { items: [{ id: i++ }], next_cursor: next };
  }, { q });
  if (cycle) await assert.rejects(tasks, /分页已变化/);
  else assert.deepEqual((await tasks).map(t => t.id), range(count));
});

const zones = ["Asia/Shanghai", "America/New_York", "Australia/Lord_Howe", "Asia/Kathmandu", "Europe/London"];
const zoneOf = pick => zones[pick(zones.length)];

property("Week segments conserve elapsed time across DST, midnight and skipped days", pick => {
  const [zone, day] = [
    ["America/New_York", "2024-03-10"], ["America/New_York", "2024-11-03"],
    ["Australia/Lord_Howe", "2024-04-07"], ["Australia/Lord_Howe", "2024-10-06"],
    ["Pacific/Apia", "2011-12-30"], ["Asia/Kathmandu", "2028-02-29"],
  ][pick(6)];
  const [lo, hi] = civilBounds(day, zone);
  const start = lo + (pick(2200) - 720) * 60000, end = start + (1 + pick(1500)) * 60000;
  const a = new Date(start).toISOString(), b = new Date(end).toISOString();
  const slots = weekSegments("item", a, b, day, zone);
  assert.equal(onDay({ schedule: { kind: "time-range", start_at: a, end_at: b } }, day, zone), slots.length > 0);
  assert.equal(slots.reduce((ms, s) => ms + (s.end - s.start) * 60000, 0), Math.max(0, Math.min(end, hi) - Math.max(start, lo)));
  assert(wallTimeCandidates(localTime(a, zone), zone).includes(a));
});

property("Monthly repeats skip nonexistent dates, and Gantt never obscures a sibling or deadline", pick => {
  const day = 28 + pick(4), year = 2023 + pick(8), first = year + "-01-" + day;
  const dates = repeatDates({ kind: "date-range", start_date: first, end_date: first },
    { frequency: "monthly", until: year + "-12-31" });
  const actual = range(12).map(i => new Date(Date.UTC(year, i, day))).filter(d => d.getUTCDate() === day);
  assert.deepEqual(dates, actual.map(d => d.toISOString().slice(0, 10)));
  const days = range(28).map(i => addDays(first, i));
  const items = dates.map((id, i) => {
    const start = days[pick(25)];
    return { id, series_id: "repeat", due_date: days[pick(28)], schedule: {
      kind: "date-range", start_date: start, end_date: addDays(start, i % 4),
    }};
  });
  const lanes = ganttLanes(items.map(item => ({ group: "g", item })), days, "UTC");
  assert.deepEqual(lanes.flatMap(l => l.members.map(m => m.id)).sort(), dates);
  for (const { members } of lanes)
    for (const d of days) assert(members.filter(m => onDay(m, d, "UTC")).length <= 1);
});

property("Milestone observations, report dates and task occurrences partition independently", pick => {
  const from = "2028-02-12", to = "2028-03-13", zone = zoneOf(pick);
  const date = () => addDays(from, pick(40) - 4);
  const instant = () => date() + (pick(2) ? "T23:00:00Z" : "T02:00:00Z");
  const points = range(30).map(() => ({ date: date(), value: [null, 0, pick(90)][pick(3)], report_id: "0" }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const todos = range(20).map(id => ({ id: String(id), done: !!pick(2), archived: !pick(4),
    schedule: pick(2) ? { start_at: instant() } : { start_date: date() } }));
  const reports = range(10).map(id => ({ id: String(id), date: instant() }));
  const periods = [{ date: date(), tasks: ["0", "2"] }];
  const metric = pick(2) ? "count" : "", aggregate = pick(2) ? "latest" : "sum";
  const rows = trend({ points, todos, periods, reports, metric, aggregate, baseline: 5 }, from, to, [1, 7, 14][pick(3)], zone);
  assert.equal(rows[0].start, from);
  assert.equal(rows.at(-1).end, to);
  for (const [i, r] of rows.entries()) {
    if (i) assert.equal(addDays(rows[i - 1].end, 1), r.start);
    const inside = d => d >= r.start && d <= r.end;
    const tasks = todos.filter(t => !t.archived && inside(periods[0].tasks.includes(t.id)
      ? periods[0].date : t.schedule.start_date ?? civilDay(t.schedule.start_at, zone)));
    const done = tasks.filter(t => t.done).length;
    const values = points.filter(p => p.value != null && p.date <= r.end);
    const amount = values.reduce((v, p) => aggregate === "sum" ? v + p.value : p.value, 5);
    assert.deepEqual(r.tasks, tasks);
    assert.deepEqual(r.observations, points.filter(p => inside(p.date)));
    assert.deepEqual(r.publications, reports.filter(p => inside(civilDay(p.date, zone))));
    assert.deepEqual([r.amount, r.done, r.points, r.total, r.reports],
      [metric ? amount : done, done, metric ? values.filter(p => inside(p.date)).length : tasks.length, tasks.length, r.publications.length]);
  }
});
