import test from "node:test";
import assert from "node:assert/strict";
import { activityGroups, activityHref, activityTitle } from "../apps/web/lib/activity.ts";

const edit = { id: "event", context_id: "doc", created_at: "2026-11-20T12:00:00Z", actor_id: "author", kind: "context", action: "context-edit", title: "First draft" };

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
