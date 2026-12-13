import { statisticsCalendarEvents } from "./calendar-demo.ts";
import { blankContext } from "./context.ts";
import type {
  AIAction,
  AIConfig,
  AIConversation,
  AITurn,
  AITemplate,
  AIJob,
  AIMCP,
} from "./assistant";
import type { Meta, Report } from "./types";
import { extractionPageSize } from "./ai-operations.ts";
import type { Todo, TodoBoardData } from "./todo";
import { validCivilDay, wallTimeCandidates, civilDay } from "./calendar.ts";
const autoRuns = new Map<string, unknown>();
const templateItems: AITemplate[] = [
  {
    id: "builtin-wiki",
    scope: "builtin",
    title: "Organize Context Wiki",
    description: "Review sources, maintain introductions and indexes",
    instructions:
      "Organize the bounded project Wiki: read the directory and original sources, deduplicate, disclose gaps and prepare sourced pending documents/indexes. Human confirmation is required. Use plain language, a clear topic, supported text diagrams/tables when useful, and consolidate related material into an existing main document or parent index before creating fragments.",
    parameters: [
      { name: "project", label: "Project", required: false },
      { name: "period", label: "Period", required: false },
    ],
    tools: [
      "read_context_tree",
      "find_context",
      "read_context",
      "propose_context",
    ],
    version: 1,
    revision: 1,
    editable: false,
  },
  {
    editable: false,
    id: "builtin-context-init",
    scope: "builtin",
    title: "Initialize Context",
    description: "Extract a first knowledge set from project evidence",
    instructions:
      "Initialize Context for {{project}} during {{period}}. Read bounded original sources and existing Context, reuse duplicates, disclose conflicts and propose at most five sourced pending drafts. Human confirmation is required.",
    parameters: [
      { name: "project", label: "Project", required: true },
      { name: "period", label: "Period", required: false },
    ],
    tools: [
      "read_workspace",
      "find_context",
      "read_context",
      "read_handoff",
      "find_todos",
      "find_reports",
      "read_todo",
      "read_report",
      "read_calendar",
      "propose_context",
    ],
    version: 1,
    revision: 1,
  },
  {
    editable: false,
    id: "builtin-knowledge",
    scope: "builtin",
    title: "Remember a decision",
    description: "Traceable decisions and constraints",
    instructions:
      "Read sources and prepare pending knowledge for {{project}} only when requested.",
    parameters: [{ name: "project", label: "Project", required: false }],
    tools: ["find_context", "read_context", "propose_context"],
    version: 1,
    revision: 1,
  },
  {
    id: "builtin-resume",
    scope: "builtin",
    title: "Resume collaboration",
    description: "Work, feedback and next steps",
    instructions:
      "Read project {{project}} and cite original tasks, reports and schedules. Feedback is not execution authority.",
    parameters: [{ name: "project", label: "Project", required: false }],
    tools: [
      "read_workspace",
      "read_handoff",
      "read_changes",
      "find_todos",
      "find_reports",
      "read_todo",
      "read_report",
    ],
    version: 1,
    revision: 1,
    editable: false,
  },
  {
    id: "builtin-advance",
    scope: "builtin",
    title: "Advance task",
    description: "Preview task changes",
    instructions:
      "Prepare only the user's requested task change in {{project}}. Read its revision and confirm before execution.",
    parameters: [{ name: "project", label: "Project", required: false }],
    tools: [
      "read_workspace",
      "read_handoff",
      "find_todos",
      "read_todo",
      "propose_task_change",
    ],
    version: 1,
    revision: 1,
    editable: false,
  },
  {
    id: "builtin-progress",
    scope: "builtin",
    title: "Project progress",
    description: "Tasks, evidence and blockers",
    instructions:
      "Review project {{project}} using verified tasks, reports and schedules.",
    parameters: [{ name: "project", label: "Project", required: false }],
    tools: [
      "read_workspace",
      "find_todos",
      "find_reports",
      "read_calendar",
      "read_todo",
      "read_report",
    ],
    version: 1,
    revision: 1,
    editable: false,
  },
  {
    id: "builtin-schedule",
    scope: "builtin",
    title: "Schedule tasks",
    description: "Preview task schedules",
    instructions: "Prepare schedule drafts for {{project}} during {{dates}}.",
    parameters: [
      { name: "project", label: "Project", required: false },
      { name: "dates", label: "Dates", required: false },
    ],
    tools: [
      "read_workspace",
      "find_todos",
      "read_calendar",
      "read_todo",
      "propose_schedule",
    ],
    version: 1,
    revision: 1,
    editable: false,
  },
  {
    id: "builtin-brief",
    scope: "builtin",
    title: "Delivery brief",
    description: "Verified delivery evidence",
    instructions: "Draft a delivery brief for {{project}}.",
    parameters: [{ name: "project", label: "Project", required: false }],
    tools: [
      "read_workspace",
      "find_todos",
      "find_reports",
      "read_todo",
      "read_report",
      "propose_report",
    ],
    version: 1,
    revision: 1,
    editable: false,
  },
];
const jobs = new Map<string, AIJob>();
const connections = new Map<string, AIMCP>();
function demoNextRun(input: Record<string, unknown>) {
  const zone = String(input.timezone || "");
  const clock = String(input.local_time || "");
  const weekdays = input.weekdays as number[];
  if (
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(clock) ||
    !Array.isArray(weekdays) ||
    !weekdays.length
  )
    throw Error("时间或工作日无效");
  const now = Date.now();
  const today = civilDay(new Date(now).toISOString(), zone);
  for (let n = 0; n < 10; n++) {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    if (!weekdays.includes(d.getUTCDay())) continue;
    const at = wallTimeCandidates(
      `${d.toISOString().slice(0, 10)}T${clock}`,
      zone,
    )[0];
    if (at && Date.parse(at) > now) return at;
  }
  throw Error("无法计算下次运行时间");
}
const conversations = new Map<string, AIConversation>();
const actions = new Map<string, AIAction>();
const turns = new Map<string, { conversation_id: string; turn: AITurn }>();
const config: AIConfig = {
  id: "demo-ai",
  scope: "team",
  name: "CoFlow Demo",
  provider: "compatible",
  protocol: "chat-completions",
  base_url: "",
  model: "Synthetic",
  revision: 1,
  is_default: true,
  verified_at: "2026-11-01T00:00:00Z",
  editable: false,
};
type Call = (path: string, init?: RequestInit) => Promise<unknown>;
export async function assistantDemo(
  path: string,
  method: string,
  input: Record<string, unknown>,
  meta: Meta,
  todos: Todo[],
  reports: Report[],
  call: Call,
): Promise<unknown> {
  const url = new URL(path, "https://offline.invalid");
  path = url.pathname;
  const autoJSON = (body: unknown, method: string) => ({
    method,
    body: JSON.stringify(body),
  });
  if (path === "/assistant/context-plan" && method === "GET") {
    const q = url.searchParams,
      history = q.get("mode") === "history";
    const offset = Number(q.get("offset") || 0);
    const limit = Number(q.get("limit") || extractionPageSize);
    const coverage = q.get("coverage") || (history ? "all" : "pending");
    const docs = (await call("/context?limit=100")) as {
      items: import("./context").ContextEntry[];
    };
    const seen = new Set(
      docs.items
        .filter((x) => ["active", "pending"].includes(x.state))
        .flatMap((x) =>
          x.sources
            .filter((r) => !r.changed && !r.archived)
            .map((r) => JSON.stringify([r.kind, r.id, r.revision])),
        ),
    );
    let skipped = 0;
    const scope = (x: Report | Todo | import("./calendar").CalendarEvent) => {
      if ("archived" in x && x.archived) return false;
      const owner = "author_id" in x ? x.author_id : x.assignee_id;
      if (
        (q.get("member") && q.get("member") !== owner) ||
        (q.get("project") && q.get("project") !== x.project_id) ||
        (q.get("domain") &&
          !x.domains.includes(q.get("domain")!) &&
          !("domain" in x && x.domain === q.get("domain")))
      )
        return false;
      if (!history) return true;
      const day = civilDay(x.updated_at, q.get("timezone") || "UTC");
      return day >= q.get("from")! && day <= q.get("to")!;
    };
    const rows = (
      kind: string,
      values: (Report | Todo | import("./calendar").CalendarEvent)[],
    ) =>
      values.filter(scope).map((x) => ({
        kind,
        id: x.id,
        title: x.title,
        updated_at: x.updated_at,
        revision: String("revision" in x ? x.revision : x.updated_at),
      }));
    const items = [
      ...rows("report", reports),
      ...rows("todo", todos),
      ...rows("calendar", statisticsCalendarEvents()),
    ]
      .map((x) => ({
        ...x,
        covered: seen.has(JSON.stringify([x.kind, x.id, x.revision])),
      }))
      .filter((x) => {
        if (q.get("kind") && x.kind !== q.get("kind")) return false;
        if (!x.title.toLowerCase().includes((q.get("q") || "").toLowerCase()))
          return false;
        if (coverage === "covered") return x.covered;
        if (coverage === "pending" && x.covered) {
          skipped++;
          return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          Date.parse(b.updated_at) - Date.parse(a.updated_at) ||
          a.id.localeCompare(b.id),
      );
    return {
      snapshot: JSON.stringify(
        items.map((x) => [x.kind, x.id, x.revision, x.covered]),
      ),
      items: items.slice(offset, offset + limit),
      total: items.length,
      skipped,
    };
  }
  if (path === "/assistant/context-auto" && method === "POST") {
    const key = "auto:" + String(input.request_id || "");
    const prior = autoRuns.get(key);
    if (prior) return structuredClone(prior);
    const stale = (revision: unknown) =>
      input.source_revision && input.source_revision !== String(revision);
    const replan = {
      items: [],
      errors: ["来源已更新，请刷新原页面并重新选择"],
      reply: "",
      replan: true,
    };
    const sourceKind = String(input.source_kind || ""),
      sourceID = String(input.source_id || "");
    if (sourceKind === "context") {
      const item = (await call(
        "/context/" + encodeURIComponent(sourceID),
      )) as import("./context").ContextEntry;
      if (stale(item.revision)) return replan;
      const result = {
        items: [item],
        errors: [],
        reply:
          "Offline simulation: existing synthetic knowledge retained; no model was called.",
      };
      autoRuns.set(key, result);
      return result;
    }
    if (!sourceID)
      return {
        items: [],
        errors: [],
        reply: "Offline simulation: no new source selected.",
      };
    const source = (await call(
      (sourceKind === "todo"
        ? "/todos/"
        : sourceKind === "report"
          ? "/reports/"
          : "/calendar/events/") + encodeURIComponent(sourceID),
    )) as {
      title: string;
      body?: string;
      project_id?: string;
      domains?: string[];
      revision?: number;
      updated_at?: string;
    };
    if (stale(source.revision ?? source.updated_at)) return replan;
    const existing = (
      (await call("/context")) as { items: import("./context").ContextEntry[] }
    ).items.find((x) => x.source_id === `demo-auto:${sourceKind}:${sourceID}`);
    const value = await call(
      existing ? "/context/" + existing.id : "/context",
      autoJSON(
        {
          ...blankContext(),
          ...existing,
          title: source.title,
          body: source.body || source.title,
          project_id: source.project_id || "",
          domains: source.domains || [],
          kind: "background",
          state: "active",
          source_id: `demo-auto:${sourceKind}:${sourceID}`,
          sources: [
            {
              kind: sourceKind,
              id: sourceID,
              revision: String(source.revision || source.updated_at),
              quote: (source.body || source.title).slice(0, 500),
            },
          ],
          expected_revision: existing?.revision,
          operation_id: key,
        },
        existing ? "PATCH" : "POST",
      ),
    );
    const result = {
      items: [value],
      errors: [],
      reply:
        "Offline simulation: a synthetic source was copied, no model was called.",
    };
    autoRuns.set(key, result);
    return result;
  }
  if (path === "/assistant/templates" && method === "GET")
    return { items: structuredClone(templateItems) };
  if (path === "/assistant/templates" && method === "POST") {
    const t = structuredClone(input) as unknown as AITemplate;
    const i = templateItems.findIndex((v) => v.id === t.id);
    if (i >= 0 && templateItems[i].scope === "builtin")
      throw Error("内置模板不可修改");
    t.id = t.id || `demo-template-${crypto.randomUUID()}`;
    t.version = (i >= 0 ? templateItems[i].version : 0) + 1;
    t.revision = t.version;
    t.editable = true;
    if (i >= 0) templateItems[i] = t;
    else templateItems.push(t);
    return t;
  }
  if (path === "/assistant/jobs/preview")
    return {
      next_run_at: demoNextRun({
        timezone: url.searchParams.get("timezone"),
        local_time: url.searchParams.get("local_time"),
        weekdays: (url.searchParams.get("weekdays") || "")
          .split(",")
          .map(Number),
      }),
    };
  if (path === "/assistant/jobs" && method === "GET")
    return { items: [...jobs.values()] };
  if (path === "/assistant/jobs" && method === "POST") {
    const j = structuredClone(input) as unknown as AIJob;
    j.id = j.id || `demo-job-${crypto.randomUUID()}`;
    j.revision = (jobs.get(j.id)?.revision || 0) + 1;
    j.next_run_at = demoNextRun(input);
    jobs.set(j.id, j);
    return structuredClone(j);
  }
  if (path.startsWith("/assistant/jobs/") && method === "PATCH") {
    const j = jobs.get(path.split("/").pop()!);
    if (!j || j.revision !== input.expected_revision)
      throw Error("定时任务已变化");
    j.enabled = false;
    j.revision++;
    return structuredClone(j);
  }
  if (/^\/assistant\/jobs\/[^/]+\/runs$/.test(path)) return { items: [] };
  if (path === "/assistant/mcp" && method === "GET")
    return { items: [...connections.values()] };
  if (path.startsWith("/assistant/mcp") && method === "POST")
    throw Error("离线演示不连接外部 MCP 或保存令牌");
  if (path.startsWith("/assistant/conversations/") && method === "PATCH") {
    const c = conversations.get(path.split("/").pop()!);
    if (!c || c.revision !== input.expected_revision) throw Error("会话已变化");
    if (input.action === "rename") c.title = String(input.title || "");
    if (input.action === "archive") c.archived_at = new Date().toISOString();
    if (input.action === "unarchive") c.archived_at = null;
    if (input.action === "delete") c.deleted_at = new Date().toISOString();
    if (input.action === "restore") c.deleted_at = null;
    c.revision++;
    return { ok: true };
  }
  const en = input.locale !== "zh-CN";
  if (path === "/assistant/preference" && method === "PATCH")
    return { ok: true };
  if (path === "/assistant/web-configs" && method === "GET")
    return { items: [], configured: false };
  if (path.startsWith("/assistant/web-configs"))
    throw new Error("演示不连接外部联网服务");
  if (path === "/assistant/configs" && method === "GET")
    return { items: [config], configured: true };
  if (path === "/assistant/conversations" && method === "GET")
    return {
      items: [...conversations.values()]
        .reverse()
        .filter((c) => {
          const state = url.searchParams.get("state") || "active";
          return (
            (state === "deleted"
              ? !!c.deleted_at
              : state === "archived"
                ? !!c.archived_at && !c.deleted_at
                : !c.archived_at && !c.deleted_at) &&
            JSON.stringify(c)
              .toLowerCase()
              .includes((url.searchParams.get("q") || "").toLowerCase())
          );
        })
        .map(({ turns, ...c }) => c),
      next_cursor: "",
    };
  if (path.startsWith("/assistant/conversations/") && method === "GET") {
    const c = conversations.get(path.split("/").pop()!);
    if (!c) throw Error("会话不可用");
    return structuredClone(c);
  }
  if (path === "/assistant/chat" && method === "POST") {
    if (input.web_enabled) throw new Error("演示不连接外部联网服务");
    const rid = String(input.request_id || "");
    const prior = turns.get(rid);
    if (prior) return structuredClone(prior);
    const context = (input.context || {}) as Record<string, string>;
    const project = context.project;
    const tasks = todos.filter(
      (t) =>
        !t.archived &&
        (!project || t.project_id === project) &&
        (!context.domain || t.domains.includes(context.domain)) &&
        (!context.member || t.assignee_id === context.member),
    );
    const items = reports.filter(
      (r) =>
        (!project || r.project_id === project) &&
        (!context.domain || r.domains.includes(context.domain)) &&
        (!context.member || r.author_id === context.member),
    );
    const message = String(input.message || "");
    const id = String(
      input.conversation_id || `demo-chat-${crypto.randomUUID()}`,
    );
    let conversation = conversations.get(id);
    if (!conversation) {
      conversation = {
        id,
        title: message.slice(0, 45),
        config_id: config.id,
        revision: 1,
        updated_at: new Date().toISOString(),
        config_snapshot: config,
        turns: [],
      };
      conversations.set(id, conversation);
    }
    if (input.template_id) {
      const template = templateItems.find(
        (t) =>
          t.id === input.template_id && t.version === input.template_version,
      );
      if (!template) throw Error("模板不可用");
      conversation.template = structuredClone(template);
    }
    const modeText =
      message + " " + (conversation.template?.instructions || "");
    const turn: AITurn = {
      request_id: rid,
      user: message,
      reply: "",
      actions: [],
      links: tasks
        .slice(0, 4)
        .map((t) => ({ title: t.title, url: `/todo?todo=${t.id}` })),
    };
    const propose = (
      kind: string,
      title: string,
      payload: AIAction["payload"],
    ) => {
      const a: AIAction = {
        id: `demo-action-${crypto.randomUUID()}`,
        kind,
        title,
        payload: {
          ...payload,
          project_name: meta.projects.find((p) => p.id === payload.project_id)
            ?.name,
          column_name:
            payload.column_name ||
            (kind === "propose_todo" ? "待办" : undefined),
        },
        state: "pending",
      };
      turn.actions.push(a);
      actions.set(a.id, a);
    };
    if (
      ["builtin-context-init", "builtin-wiki"].includes(
        conversation.template?.id || "",
      )
    ) {
      turn.reply = en
        ? "This offline demo does not infer project knowledge. In team mode this template reads the selected project's records and existing Context, proposes sourced pending drafts, and discloses conflicts and coverage gaps. Nothing has been saved."
        : "离线演示不推断项目知识。团队模式下，此模板会读取指定项目记录与已有 Context，去重并提出带来源的待确认草稿，说明冲突与覆盖范围。本次未保存记录。";
    } else if (/记住|记录到 Context|remember|save.*context/i.test(modeText)) {
      const text = message
        .replace(/^(记住|remember)[：:\s]*/i, "")
        .slice(0, 2000);
      propose("propose_context", text.slice(0, 100), {
        knowledge: {
          ...blankContext(),
          title: text.slice(0, 100),
          body: text,
          project_id: project || "",
        },
      });
      turn.reply = en
        ? "Pending knowledge draft prepared. Confirm to save it, then review the fact in Context."
        : "知识草稿已准备，确认后保存为待确认记录。";
    } else if (
      /提交验收|撤回验收|完成任务|重开任务|移动任务|转派任务|评论任务|submit review|withdraw review|complete task|reopen task|move task|assign task|comment task/i.test(
        message,
      )
    ) {
      const task = tasks.find(
        (t) => message.includes(t.id) || message.includes(t.title),
      );
      if (!task)
        turn.reply = en
          ? "Name the exact task or paste its ID."
          : "请提供要操作的任务标题或 ID。";
      else {
        const board = (await call("/todo-board")) as TodoBoardData;
        const action = /提交验收|submit review/i.test(message)
          ? "submit-review"
          : /撤回验收|withdraw review/i.test(message)
            ? "withdraw-review"
            : /重开|reopen/i.test(message)
              ? "reopen"
              : /完成|complete/i.test(message)
                ? "complete"
                : /转派|assign/i.test(message)
                  ? "assign"
                  : /评论|comment/i.test(message)
                    ? "comment"
                    : "move";
        const member = meta.members.find((m) => message.includes(m.name));
        const target =
          action === "complete"
            ? board.columns.find((c) => c.id === board.default_done_id)
            : action === "reopen"
              ? board.columns.find(
                  (c) =>
                    c.id === task.previous_column_id && !c.done && !c.archived,
                ) || board.columns.find((c) => !c.done && !c.archived)
              : board.columns.find(
                  (c) => !c.archived && message.includes(c.name),
                );
        const comment = message.split(/[：:]/).slice(1).join(":").trim();
        if (
          (action === "submit-review" || action === "withdraw-review") &&
          !task.review
        )
          turn.reply = en
            ? "Configure acceptance criteria and a reviewer in the task first."
            : "请先在任务中配置验收标准和验收人。";
        else if (
          action === "submit-review" &&
          (!comment || task.review?.state === "pending")
        )
          turn.reply = en
            ? "Provide delivery evidence after a colon; do not resubmit a pending review."
            : "请在冒号后提供交付依据，待验收时不能重复提交。";
        else if (
          (action === "complete" || (action === "move" && target?.done)) &&
          task.review &&
          task.review.state !== "approved"
        )
          turn.reply = en
            ? "Submit for acceptance first. The designated reviewer must accept this task."
            : "请先提交验收，由指定验收人通过后完成。";
        else if (action === "assign" && !member)
          turn.reply = en
            ? "Name an existing team member."
            : "请指定当前团队的负责人。";
        else if (action === "move" && !target)
          turn.reply = en
            ? "Choose an existing task column."
            : "请指定任务的目标列。";
        else if (action === "comment" && !comment)
          turn.reply = en
            ? "Add the comment after a colon."
            : "请在冒号后填写评论内容。";
        else {
          propose("propose_task_change", task.title, {
            todo_id: task.id,
            project_id: task.project_id,
            change_action: action,
            expected_revision: task.revision,
            board_revision: board.revision,
            column_id: target?.id,
            column_name: target?.name,
            original_column_name: board.columns.find(
              (c) => c.id === task.column_id,
            )?.name,
            assignee_id: member?.id,
            assignee_name: member?.name,
            original_assignee_name: meta.members.find(
              (m) => m.id === task.assignee_id,
            )?.name,
            body:
              action === "comment" || action === "submit-review"
                ? comment
                : undefined,
          });
          turn.reply = en
            ? "Task change prepared. Review and confirm; this does not dispatch an external agent."
            : "任务变更已准备，请确认后执行；转派不会启动外部 Agent。";
        }
      }
    } else if (/简报|汇总交付|brief|delivery summary/i.test(modeText)) {
      const body =
        tasks
          .filter((t) => t.completed_at)
          .map((t) => `- ${t.title}`)
          .join("\n") ||
        items
          .slice(0, 3)
          .map((r) => `- ${r.title}`)
          .join("\n");
      const title = en ? "Project delivery summary" : "项目交付简报";
      propose("propose_report", title, {
        title,
        body,
        project_id: project || "",
        ...{
          todo_ids: tasks
            .filter((t) => t.completed_at)
            .slice(0, 20)
            .map((t) => t.id),
        },
      });
      turn.reply = en
        ? "Prepared a draft from the synthetic delivery evidence. Review and confirm to publish in this demo."
        : "已根据合成交付记录整理草稿，请检查后确认发布。";
    } else if (/排期|安排|schedule|时间|\d{4}-\d{2}-\d{2}/i.test(modeText)) {
      const dates = message.match(/\d{4}-\d{2}-\d{2}/g) || [];
      if (
        dates.length < 2 ||
        !dates.every(validCivilDay) ||
        dates[1]! < dates[0]!
      ) {
        turn.reply = en
          ? "Which date range should I use? For this demo, enter two dates, for example 2026-11-09 to 2026-11-13."
          : "希望安排在哪个日期范围？演示可输入两个日期，例如 2026-11-09 至 2026-11-13。";
      } else {
        for (const t of tasks.filter((t) => !t.completed_at).slice(0, 3))
          propose("propose_schedule", t.title, {
            todo_id: t.id,
            project_id: t.project_id,
            original_schedule: t.schedule || undefined,
            ...{ expected_revision: t.revision },
            schedule: {
              kind: "date-range",
              start_date: dates[0],
              end_date: dates[1],
            },
          });
        turn.reply = en
          ? "Prepared schedule changes. Each card needs confirmation; deadlines and completion states stay as they are."
          : "已准备排期草稿。逐项确认后生效，截止日期与完成状态保持。";
      }
    } else if (/创建|新建|create/i.test(modeText)) {
      const title = message
        .replace(/^(创建|新建)(任务)?[：:\s]*/, "")
        .slice(0, 100);
      propose("propose_todo", title, {
        title,
        body: "",
        project_id: project || "",
      });
      turn.reply = en
        ? "Task draft is ready for confirmation."
        : "任务草稿已准备，确认后创建。";
    } else {
      const done = tasks.filter((t) => t.completed_at).length;
      turn.reply = en
        ? `Synthetic overview: ${tasks.length} active tasks, ${done} completed; ${items.length} progress reports. Follow the sources for details. This demo uses scripted responses, not a live model.`
        : `合成项目概览：${tasks.length} 项任务，${done} 项已完成；${items.length} 条进度。可从来源查看细节。演示使用预设回复，不连接真实模型。`;
      turn.links.push(
        ...items
          .slice(0, 2)
          .map((r) => ({ title: r.title, url: `/?report=${r.id}` })),
      );
    }
    conversation.turns!.push(turn);
    conversation.revision++;
    conversation.updated_at = new Date().toISOString();
    const result = { conversation_id: id, turn };
    turns.set(rid, result);
    return structuredClone(result);
  }
  if (path.startsWith("/assistant/actions/")) {
    const a = actions.get(path.split("/").pop()!);
    if (!a) throw Error("草稿不可用");
    if (a.state !== "pending") return structuredClone(a);
    if (method === "PATCH" && a.kind === "propose_report") {
      a.title = String(input.title || "");
      a.payload.title = a.title;
      a.payload.body = String(input.body || "");
      return structuredClone(a);
    }
    if (method !== "POST") throw Error("助手不支持此操作");
    if (input.decision === "cancel") {
      a.state = "cancelled";
      return structuredClone(a);
    }
    if (input.decision !== "confirm") throw Error("请选择确认或取消");
    const json = (body: unknown, method: string) => ({
      method,
      body: JSON.stringify(body),
    });
    try {
      if (a.kind === "propose_context") {
        a.result = (await call(
          "/context",
          json(
            {
              ...a.payload.knowledge,
              state: "pending",
              source_id: a.id,
              operation_id: a.id,
            },
            "POST",
          ),
        )) as AIAction["result"];
      } else if (a.kind === "propose_task_change") {
        const change = a.payload.change_action;
        const body: Record<string, unknown> = {
          action: change,
          expected_revision: a.payload.expected_revision,
          operation_id: a.id,
        };
        if (change === "assign") {
          body.action = "edit";
          body.assignee_id = a.payload.assignee_id;
        } else if (change === "comment" || change === "submit-review")
          body.body = a.payload.body;
        else {
          body.board_revision = a.payload.board_revision;
          body.column_id = a.payload.column_id;
        }
        a.result = (await call(
          `/todos/${a.payload.todo_id}`,
          json(body, "PATCH"),
        )) as { id: string };
      } else if (a.kind === "propose_schedule")
        a.result = (await call(
          `/todos/${a.payload.todo_id}`,
          json({ ...a.payload, action: "edit", operation_id: a.id }, "PATCH"),
        )) as { id: string };
      else if (a.kind === "propose_todo")
        a.result = (await call(
          "/todos",
          json(
            {
              ...a.payload,
              column_id: "backlog",
              source_id: a.id,
              operation_id: a.id,
            },
            "POST",
          ),
        )) as { id: string };
      else
        a.result = (await call(
          "/reports",
          json(
            {
              ...a.payload,
              status: "progress",
              source_id: a.id,
              agent: "CoFlow Demo",
            },
            "POST",
          ),
        )) as { id: string };
      a.state = "done";
    } catch (e) {
      a.state = "failed";
      a.result = { error: (e as Error).message };
    }
    return structuredClone(a);
  }
  throw Error("演示不保存 AI 配置或 API Key");
}
