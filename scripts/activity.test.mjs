import test from "node:test";
import assert from "node:assert/strict";
import { digestActive, digestChatContext, digestIssue, digestTiles, nextTile } from "../apps/web/lib/activity-digest.ts";
import { activityGroups, activityHref, activityTitle } from "../apps/web/lib/activity.ts";

const edit = { id: "event", context_id: "doc", created_at: "2026-11-20T12:00:00Z", actor_id: "author", kind: "context", action: "context-edit", title: "First draft" };

test("card chat sends just the chosen references without changing review state", () => {
  const card = { id: "card", title: "private title", summary: "summary", next: "next", sources: [edit, { ...edit, id: "second" }] };
  assert.deepEqual(digestChatContext({card,source:card.sources[1]}), {
    page: "/inbox", digest_card: "card", digest_source: "second",
  });
  assert.equal(digestChatContext({card}).digest_source, "");
  assert.equal(card.sources[0].id, "event");
});

test("legacy report and collaboration titles have one audience-neutral action", () => {
  assert.deepEqual(activityTitle({kind:"report", title:"简报已更新：原文"}), {label:"编辑简报", subject:"原文"});
  assert.deepEqual(activityTitle({kind:"own-collaboration", title:"邀请你协作：日志"}), {label:"发起协作", subject:"日志"});
  assert.deepEqual(activityTitle({kind:"reply", action:"comment", title:"回复"}), {label:"回复你的评论", subject:"回复"});
  assert.deepEqual(activityTitle({kind:"report", action:"report-create", title:"上报进展：标题的一部分"}), {label:"上报进展", subject:"上报进展：标题的一部分"});
});

test("the same target carries its exact discussion, request, or calendar ID", () => {
  assert.equal(activityHref({ todo_id:"task", comment_id:"a&b" }), "/todo?todo=task&comment=a%26b");
  assert.equal(activityHref({ report_id:"report", comment_id:"reply" }), "/?report=report&comment=reply");
  assert.equal(activityHref({ report_id:"report", request_id:"ask" }), "/?report=report&request=ask");
  assert.equal(activityHref({ calendar_event_id:"node" }), "/calendar?mode=schedule&event=node");
  assert.equal(activityHref(edit), "/context?context=doc");
});

test("only consecutive edits to the same object by the same actor collapse", () => {
  const entries = [edit, {...edit, action:"rename"}, {...edit,actor_id:"other"}, edit, {...edit,created_at:"2026-11-20T11:50:00Z"}, {...edit,action:"context-create"}];
  assert.deepEqual(activityGroups(entries).map(group => group.length), [2,1,1,1,1]);
  assert.deepEqual(activityGroups(entries).flat(), entries);
});

test("AI brief groups by priority and preserves module refresh windows", () => {
  const board = { sections: {
    timeline: {from:"before", to:"login", updated:"morning", cards:[{id:"a",priority:"progress"}]},
    todo: {from:"before", to:"now", updated:"afternoon", cards:[{id:"b",priority:"gap"}, {id:"c",priority:"attention"}]},
    data: {cards:[{id:"d",priority:"highlight"}]},
  }};
  assert.deepEqual(digestTiles(board,"all").map(c=>c.id),["c","b","d","a"]);
  assert.deepEqual(digestTiles(board,"todo").map(c=>[c.id,c.to]),[["c","now"],["b","now"]]);
  assert.equal(digestTiles(board,"timeline")[0].to,"login");
  assert.deepEqual(digestTiles(board,"context"),[]);
});

test("focus review skips finished cards, wraps and returns to tiles", () => {
  const ids = ["a","b","c","d"];
  assert.equal(nextTile(ids,"a",["b"]), "c");
  assert.equal(nextTile(ids,"d",["a","c"]), "b");
  assert.equal(nextTile(ids,"d",["a","b","c"]), "");
  assert.equal(nextTile(["a"],"a",[]), "");
});

test("digest status distinguishes paused, missing and mixed batch failures", () => {
  const run = { state: "partial", modules: ["timeline","todo"], done: 2, failed: ["timeline","todo"] };
  assert.equal(digestActive(null),false);
  for(const state of ["queued","running"]) assert.equal(digestActive({ state }), true);
  assert.deepEqual(digestIssue(run), { module: "timeline", code: "unknown", other: 1 });
  run.batches = [
    {module:"timeline",state:"failed",error:"timeout"},
    {module:"todo",state:"failed",error:"output_length"}
  ];
  assert.deepEqual(digestIssue(run), { module: "timeline", code: "timeout", other: 1 });
  const stopped={...run, state:"stopped",error:"stopped",done:1,failed:["timeline"],batches:run.batches.slice(0,1)};
  assert.equal(digestActive(stopped),false);
  assert.deepEqual(digestIssue(stopped), { module:"todo", code:"stopped", other:1 });
});
