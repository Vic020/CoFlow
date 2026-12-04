import type { Notification } from "./types";

export type ActivityEntry = Partial<Notification> & Pick<Notification, "id" | "kind" | "title" | "created_at"> & {
  context_id?: string;
  starred?: boolean;
};

export type InboxPage = {
  items: Notification[];
  unread_count: number;
  response_count: number;
  next_cursor?: string;
};

const actions: Record<string, string> = {
  "report-create": "上报进展", "report-edit": "编辑简报", "report-status": "状态已更新", report: "简报更新",
  "collaboration-create": "发起协作", "collaboration-open": "重新打开协作", "collaboration-in_progress": "推进协作",
  "collaboration-blocked": "协作受阻", "collaboration-done": "完成协作", "collaboration-cancelled": "取消协作", collaboration: "协作更新",
  comment: "简报评论", "comment-reply": "评论回复", reply: "回复你的评论",
  "context-create": "创建文档", "context-edit": "编辑文档", "context-restore": "恢复文档", "context-confirm": "确认文档",
  "context-review": "复核文档", "context-merge-sources": "合并来源", context: "Context 更新",
  "context-classification": "调整分类", "context-archive": "归档文档", "context-merge": "合并文档",
  "calendar-create": "新建日历节点", "calendar-edit": "修改日历节点", "calendar-archive": "归档日历节点", "calendar-restore": "恢复日历节点", calendar: "排期更新",
  "project-move": "迁移项目", rename: "修改标题", "todo-created": "新建任务", "todo-assigned": "任务分配",
  "todo-review": "验收更新", "todo-comment": "任务评论", "todo-updated": "任务更新", "todo-report": "关联进展",
  "todo-blocked": "任务受阻", "todo-unblocked": "阻塞解除", "todo-complete": "完成任务", "todo-reopen": "重新打开任务",
  "todo-archive": "归档任务", "todo-restore": "恢复任务", "todo-move": "移动任务", "todo-schedule": "调整任务排期",
  "todo-submit-review": "提交验收", "todo-withdraw-review": "撤回验收", "todo-approve-review": "通过验收",
  "todo-request-changes": "要求修改", "todo-delete-comment": "删除评论", "todo-restore-comment": "恢复评论",
  "starred-report": "已星标简报",
};

// Old notifications included a localized action in the stored title. Strip it only
// for the matching legacy event kind, never from a new user-authored subject.
const legacyPrefixes: Record<string, Record<string, string>> = {
  report: { "上报进展": "上报进展", "更新进展": "更新进展", "简报已更新": "编辑简报", "状态已更新": "状态已更新" },
  collaboration: { "邀请你协作": "发起协作", "协作有新进展": "协作更新" },
  comment: { "新评论": "简报评论" }, "comment-reply": { "新评论": "评论回复" }, reply: { "新评论": "回复你的评论" },
};

export function activityTitle(item: ActivityEntry) {
  const kind = item.kind.replace(/^own-/, "");
  if (!item.action) {
    for (const [prefix, label] of Object.entries(legacyPrefixes[kind] ?? {})) {
      if (item.title.startsWith(prefix + "：")) return { label, subject: item.title.slice(prefix.length + 1) };
    }
  }
  const reply = kind === "reply" || kind === "comment-reply";
  return { label: actions[reply ? kind : item.action ?? kind] ?? actions[kind] ?? "动态更新", subject: item.title };
}

export function activityHref(item: ActivityEntry) {
  if (item.context_id) return "/context?" + new URLSearchParams({ context: item.context_id });
  if (item.calendar_event_id) return "/calendar?" + new URLSearchParams({ mode: "schedule", event: item.calendar_event_id });
  const query = new URLSearchParams(item.todo_id ? { todo: item.todo_id } : { report: item.report_id ?? "" });
  if (item.comment_id) query.set("comment", item.comment_id);
  if (item.request_id) query.set("request", item.request_id);
  return (item.todo_id ? "/todo?" : "/?") + query;
}

export function activityGroups(items: ActivityEntry[]) {
  const groups: ActivityEntry[][] = [];
  const edits = new Set(["context-edit", "rename", "report-edit", "todo-updated", "calendar-edit"]);
  for (const item of items) {
    const group = groups.at(-1);
    const first = group?.[0];
    if (group && first && edits.has(item.action ?? "") && edits.has(first.action ?? "") &&
        first.actor_id === item.actor_id && first.project_id === item.project_id &&
        activityHref(first) === activityHref(item) &&
        Date.parse(first.created_at) - Date.parse(item.created_at) <= 5 * 60_000) {
      group.push(item);
    } else {
      groups.push([item]);
    }
  }
  return groups;
}
