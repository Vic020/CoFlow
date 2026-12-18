"use client";
import { useEffect, useState } from "react";
import { taskLabel, taskDay } from "@/lib/task-dates";
import { type Meta, request } from "@/lib/types";
import {
  actions,
  kinds,
  copySpec,
  newSpec,
  type Change,
  type Milestone,
  type Spec,
  type Sources,
  type Period,
} from "@/lib/milestone";
import { civilDay, addDays, validCivilDay } from "@/lib/calendar";
import { useSharedFilters } from "./shared-filters";
import { useI18n } from "./i18n-provider";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "./ui/dialog";
import { Button } from "./ui/button";
import { LoadingStatus } from "./ui/loading-status";

export type Edit = {
  kind?: Spec["kind"];
  action: string;
  m?: Milestone;
  period?: Period;
  report?: string;
  todo?: string;
  event?: string;
  context?: string;
  day?: string;
  bind?: boolean;
};
const groups = [
  ["todos", "todo_ids", "关联任务"],
  ["events", "event_ids", "日历节点"],
  ["reports", "report_ids", "关联简报"],
  ["contexts", "context_ids", "团队知识"],
] as const;
export function MilestoneEditor({
  edit,
  meta,
  project,
  onClose,
  onSave,
}: {
  edit: Edit;
  meta: Meta;
  project: string;
  onClose: () => void;
  onSave: (v: Milestone) => void;
}) {
  const { t, timeZone } = useI18n();
  const { filters } = useSharedFilters();
  const { m, action, period } = edit,
    today = civilDay(new Date(), timeZone),
    base = action === "edit" || action === "create";
  const [s, set] = useState<Spec>(() => {
    if (m) {
      const spec = copySpec(m);
      if (edit.todo && !spec.todo_ids.includes(edit.todo))
        spec.todo_ids.push(edit.todo);
      if (edit.event && !spec.event_ids.includes(edit.event))
        spec.event_ids.push(edit.event);
      if (edit.context && !spec.context_ids.includes(edit.context))
        spec.context_ids.push(edit.context);
      return spec;
    }
    const kind = edit.kind || "release";
    return {
      ...newSpec(
        edit.day && validCivilDay(edit.day) ? edit.day : today,
        project || meta.projects[0]?.id || "",
        filters.member || meta.current_user,
      ),
      domain: filters.domain,
      kind,
      metric: kind === "campaign" ? t("发帖量") : kind === "goal" ? "DAU" : "",
      unit: kind === "campaign" ? t("篇") : "",
      aggregate: kind === "campaign" ? "sum" : "latest",
      target: kind === "campaign" ? 4 : 100,
      event_ids: edit.event ? [edit.event] : [],
      todo_ids: edit.todo ? [edit.todo] : [],
      report_ids: edit.report ? [edit.report] : [],
    };
  });
  const field = <K extends keyof Spec>(k: K, v: Spec[K]) =>
    set((x) => ({ ...x, [k]: v }));
  const [busy, setBusy] = useState(false),
    [error, fail] = useState(""),
    [sourceError, setSourceError] = useState(""),
    [options, load] = useState<Sources | null>(null);
  const [query, search] = useState("");
  const [pointTask, pickTask] = useState("");
  const [day, date] = useState(
      period?.date ||
        (edit.day && edit.day >= s.start && edit.day <= s.end
          ? edit.day
          : "") ||
        (today < s.start ? s.start : today > s.end ? s.end : today),
    ),
    [note, write] = useState(""),
    [value, number] = useState(""),
    [rid, select] = useState(edit.report || ""),
    [future, following] = useState(false);
  const [receipt] = useState(() => ({ body: "", id: "" }));
  const affected =
    m?.periods.filter(
      (v) =>
        v === period ||
        (future &&
          period &&
          v.original > period.original &&
          !v.skipped &&
          v.date === v.original),
    ) || [];
  const offset = period
    ? (Date.parse(day) - Date.parse(period.date)) / 86400000
    : 0;
  const op = action === "move" || action === "skip" || action === "restore";
  const needed = base || action === "checkin";
  useEffect(() => {
    if (!needed || !s.project_id) return;
    let valid = true;
    load(null);
    setSourceError("");
    request<Sources>(
      "/milestones/options?project=" + encodeURIComponent(s.project_id),
    )
      .then((v) => {
        if (valid) load(v);
      })
      .catch((e) => {
        if (valid) setSourceError(e.message);
      });
    return () => {
      valid = false;
    };
  }, [s.project_id, needed]);
  async function save() {
    if (busy) return;
    const change: Change = {
      action,
      id: m?.id,
      expected_revision: m?.revision,
      edit_bindings: action === "edit" || undefined,
    };
    if (base) change.spec = s;
    if (action === "checkin")
      change.point = {
        date: day,
        value: value === "" ? null : Number(value),
        report_id: rid,
        todo_id: pointTask,
        note,
      };
    if (op && m && period) {
      change.original = period.original;
      if (action === "move") {
        change.date = day;
        change.future = future;
      }
      change.task_revisions = Object.fromEntries(
        m.todos
          .filter((x) => affected.some((v) => v.tasks.includes(x.id)))
          .map((x) => [x.id, x.revision!]),
      );
    }
    const body = JSON.stringify(change);
    if (body !== receipt.body) {
      receipt.body = body;
      receipt.id = crypto.randomUUID();
    }
    setBusy(true);
    fail("");
    try {
      onSave(
        await request<Milestone>("/milestones", {
          method: "POST",
          body: JSON.stringify({ operation_id: receipt.id, change }),
        }),
      );
    } catch (e) {
      fail((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const members = (
    <>
      <option value="">{t("未分配")}</option>
      {meta.members.map((u) => (
        <option key={u.id} value={u.id}>
          {u.name}
        </option>
      ))}
    </>
  );
  const range = (
    a: string,
    b: string,
    fa: (v: string) => void,
    fb: (v: string) => void,
  ) => (
    <div className="ms-pair">
      <label>
        {t("开始日期")}
        <input
          type="date"
          required
          value={a}
          onChange={(e) => fa(e.target.value)}
        />
      </label>
      <label>
        {t("结束日期")}
        <input
          type="date"
          required
          min={a}
          value={b}
          onChange={(e) => fb(e.target.value)}
        />
      </label>
    </div>
  );
  const reportChoices = options?.reports || [];
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !busy) onClose();
      }}
    >
      <DialogContent className="ms-modal">
        <DialogTitle>
          {edit.bind ? t("绑定任务与期次") : t(actions[action])}
        </DialogTitle>
        <DialogDescription className="sr-only">
          {m?.title || "Milestone"}
        </DialogDescription>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="ms-form">
            {edit.context && (
              <p className="ms-summary">
                {t("Context 已保存。确认后关联到此里程碑。")}
              </p>
            )}
            {base && (
              <>
                {!edit.bind && (
                  <>
                    {action === "create" && (
                      <div className="ms-types">
                        {(Object.keys(kinds) as Spec["kind"][]).map((kind) => (
                          <button
                            key={kind}
                            type="button"
                            aria-pressed={s.kind === kind}
                            onClick={() => {
                              set({
                                ...s,
                                kind,
                                version: "",
                                metric:
                                  kind === "campaign"
                                    ? t("发帖量")
                                    : kind === "goal"
                                      ? "DAU"
                                      : "",
                                unit: kind === "campaign" ? t("篇") : "",
                                aggregate:
                                  kind === "campaign" ? "sum" : "latest",
                                target: kind === "campaign" ? 4 : 100,
                              });
                            }}
                          >
                            {t(kinds[kind])}
                          </button>
                        ))}
                      </div>
                    )}
                    <label>
                      {t("里程碑名称")}
                      <input
                        autoFocus
                        required
                        maxLength={100}
                        value={s.title}
                        onChange={(e) => field("title", e.target.value)}
                        placeholder={t("预期交付或达成的结果")}
                      />
                    </label>
                    <div className="ms-pair">
                      <label>
                        {t("项目")}
                        <select
                          value={s.project_id}
                          disabled={
                            !!m || !!edit.report || !!edit.todo || !!edit.event
                          }
                          required
                          onChange={(e) =>
                            set({
                              ...s,
                              project_id: e.target.value,
                              todo_ids: [],
                              event_ids: [],
                              report_ids: [],
                              context_ids: [],
                            })
                          }
                        >
                          <option value="">{t("选择项目")}</option>
                          {meta.projects.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        {t("负责人")}
                        <select
                          value={s.assignee_id}
                          onChange={(e) => field("assignee_id", e.target.value)}
                        >
                          {members}
                        </select>
                      </label>
                    </div>
                    <label>
                      {t("领域")}
                      <select
                        value={s.domain}
                        onChange={(e) => field("domain", e.target.value)}
                      >
                        <option value="">{t("未归属")}</option>
                        {meta.domains.map((d) => (
                          <option key={d}>{d}</option>
                        ))}
                      </select>
                    </label>
                    {range(
                      s.start,
                      s.end,
                      (v) => field("start", v),
                      (v) => field("end", v),
                    )}
                    {s.kind !== "goal" && (
                      <label>
                        {t("版本号")}
                        <input
                          placeholder="v1.0.0"
                          required={s.kind === "release"}
                          value={s.version}
                          onChange={(e) => field("version", e.target.value)}
                        />
                      </label>
                    )}
                    {s.kind !== "release" && (
                      <>
                        <div className="ms-pair">
                          <label>
                            {t("指标名称")}
                            <input
                              required
                              list="ms-metrics"
                              value={s.metric}
                              onChange={(e) => field("metric", e.target.value)}
                            />
                            <datalist id="ms-metrics">
                              {[
                                "DAU",
                                "客户数",
                                "付费率",
                                "粉丝数",
                                "发帖量",
                              ].map((v) => (
                                <option key={v} value={t(v)} />
                              ))}
                            </datalist>
                          </label>
                          <label>
                            {t("记录方式")}
                            <select
                              value={s.aggregate}
                              onChange={(e) =>
                                field(
                                  "aggregate",
                                  e.target.value as Spec["aggregate"],
                                )
                              }
                            >
                              <option value="latest">{t("取最新值")}</option>
                              <option value="sum">{t("基线加累计增量")}</option>
                            </select>
                          </label>
                        </div>
                        <div className="ms-three">
                          {(["baseline", "target"] as const).map((k) => (
                            <label key={k}>
                              {t(k === "baseline" ? "基线" : "目标值")}
                              <input
                                type="number"
                                step="any"
                                required
                                defaultValue={s[k]}
                                key={s.kind}
                                onChange={(e) =>
                                  field(k, e.target.valueAsNumber)
                                }
                              />
                            </label>
                          ))}
                          <label>
                            {t("单位")}
                            <input
                              value={s.unit}
                              placeholder="%"
                              onChange={(e) => field("unit", e.target.value)}
                            />
                          </label>
                        </div>
                      </>
                    )}
                    <label>
                      {s.kind === "release" ? "Changelog" : t("计划说明")}
                      <textarea
                        rows={3}
                        value={s.changelog}
                        onChange={(e) => field("changelog", e.target.value)}
                      />
                    </label>
                  </>
                )}
                {edit.bind && (
                  <div className="ms-meta">
                    {m?.title} · {s.start} — {s.end}
                  </div>
                )}
                <details
                  open={
                    edit.bind ||
                    !!edit.todo ||
                    !!edit.report ||
                    !!edit.event ||
                    !!edit.context
                  }
                >
                  <summary>
                    {t("关联工作")} ·{" "}
                    {groups.reduce((sum, [, key]) => sum + s[key].length, 0)}
                  </summary>
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => search(e.target.value)}
                    placeholder={t("搜索任务、日历、简报或知识")}
                  />
                  {options &&
                    groups.map(([key, fieldKey, label]) => {
                      const choices = [
                        ...options[key],
                        ...(m?.[key] || []).filter(
                          (x) => !options[key].some((y) => y.id === x.id),
                        ),
                      ].filter(
                        (x) =>
                          taskLabel(x, timeZone)
                            .toLowerCase()
                            .includes(query.trim().toLowerCase()) &&
                          !(
                            key === "todos" &&
                            m?.periods.some((p) => p.tasks.includes(x.id))
                          ),
                      );
                      const within = choices.filter((x) => {
                        const day = taskDay(x.schedule, timeZone);
                        return !x.archived && day >= s.start && day <= s.end;
                      });
                      const all = within.every((x) =>
                        s[fieldKey].includes(x.id),
                      );
                      return (
                        <details
                          key={key}
                          open={
                            !!query ||
                            !!s[fieldKey].length ||
                            (!!edit.bind && key === "todos")
                          }
                        >
                          <summary>
                            {t(label)} · {s[fieldKey].length}
                          </summary>
                          {key === "todos" && !!within.length && (
                            <button
                              className="ms-link"
                              type="button"
                              onClick={() => {
                                const ids = new Set(within.map((x) => x.id));
                                field(
                                  "todo_ids",
                                  all
                                    ? s.todo_ids.filter((id) => !ids.has(id))
                                    : [...new Set([...s.todo_ids, ...ids])],
                                );
                              }}
                            >
                              {t(
                                all
                                  ? "取消选择范围内的任务"
                                  : "全选日期范围内的任务",
                              )}{" "}
                              · {within.length}
                            </button>
                          )}
                          <div className="ms-choices">
                            {!choices.length && (
                              <small>{t("暂无匹配记录")}</small>
                            )}
                            {choices.map((x) => (
                              <label key={x.id} className="ms-check">
                                <input
                                  type="checkbox"
                                  checked={s[fieldKey].includes(x.id)}
                                  onChange={(e) =>
                                    field(
                                      fieldKey,
                                      e.target.checked
                                        ? [...s[fieldKey], x.id]
                                        : s[fieldKey].filter(
                                            (id) => id !== x.id,
                                          ),
                                    )
                                  }
                                />
                                {x.title}{" "}
                                {x.recurrence && (
                                  <small>↻ #{x.recurrence.index}</small>
                                )}
                                {(key === "events" || key === "todos") && (
                                  <small>
                                    {x.schedule?.start_date ||
                                      (x.schedule?.start_at
                                        ? civilDay(
                                            x.schedule.start_at,
                                            timeZone,
                                          )
                                        : "")}
                                  </small>
                                )}
                              </label>
                            ))}
                            {s[fieldKey]
                              .filter(
                                (id) =>
                                  !options[key].some((x) => x.id === id) &&
                                  !m?.[key].some((x) => x.id === id),
                              )
                              .map((id) => (
                                <button
                                  key={id}
                                  type="button"
                                  onClick={() =>
                                    field(
                                      fieldKey,
                                      s[fieldKey].filter((x) => x !== id),
                                    )
                                  }
                                >
                                  {t("移除不可用的引用")}
                                </button>
                              ))}
                          </div>
                        </details>
                      );
                    })}
                </details>
              </>
            )}
            {action === "checkin" && m && (
              <>
                {m.todos.length > 0 && (
                  <label>
                    {t("关联任务或期次")}
                    <select
                      value={pointTask}
                      onChange={(e) => {
                        pickTask(e.target.value);
                        const d = taskDay(
                          m.todos.find((x) => x.id === e.target.value)
                            ?.schedule,
                          timeZone,
                        );
                        if (d >= m.start && d <= m.end) date(d);
                      }}
                    >
                      <option value="">{t("不关联")}</option>
                      {m.todos
                        .filter((x) => !x.archived)
                        .map((x) => (
                          <option key={x.id} value={x.id}>
                            {taskLabel(x, timeZone)}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                <label>
                  {t("记录日期")}
                  <input
                    type="date"
                    min={s.start}
                    max={s.end}
                    required
                    value={day}
                    onChange={(e) => date(e.target.value)}
                  />
                </label>
                {s.metric && (
                  <label>
                    {s.metric} ·{" "}
                    {s.aggregate === "sum" ? t("本次增量") : t("本次数值")}{" "}
                    {s.unit}
                    <input
                      type="number"
                      step="any"
                      value={value}
                      onChange={(e) => number(e.target.value)}
                    />
                  </label>
                )}
                <label>
                  {t("关联简报")}
                  <select value={rid} onChange={(e) => select(e.target.value)}>
                    <option value="">{t("不关联")}</option>
                    {rid && !reportChoices.some((r) => r.id === rid) && (
                      <option value={rid}>{t("当前简报")}</option>
                    )}
                    {reportChoices.map((r) => (
                      <option value={r.id} key={r.id}>
                        {r.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t("进展说明")}
                  <textarea
                    rows={3}
                    value={note}
                    onChange={(e) => write(e.target.value)}
                  />
                </label>
              </>
            )}
            {op && period && (
              <>
                {action === "move" && (
                  <>
                    <label>
                      {t("调整至")}
                      <input
                        type="date"
                        min={s.start}
                        max={s.end}
                        required
                        value={day}
                        onChange={(e) => date(e.target.value)}
                      />
                    </label>
                    <label className="ms-check">
                      <input
                        type="checkbox"
                        checked={future}
                        onChange={(e) => following(e.target.checked)}
                      />
                      {t("本期及以后，保留已改期期次")}
                    </label>
                  </>
                )}
                <div className="ms-summary">
                  {action === "skip"
                    ? t("归档本期未开始的任务，可恢复")
                    : t("影响任务数")}{" "}
                  · {affected.reduce((n, v) => n + v.tasks.length, 0)}
                  {affected.map((v) => (
                    <p key={v.original}>
                      {v.date}{" "}
                      {action === "move" && day
                        ? " → " + addDays(v.date, offset)
                        : ""}{" "}
                      · {v.steps.map((step) => step.title).join(" / ")}
                    </p>
                  ))}
                </div>
              </>
            )}
            {!base && !op && action !== "checkin" && (
              <p>
                {m?.title} · {t("仅修改里程碑状态，关联任务保持原状")}
              </p>
            )}
            {needed && (
              <LoadingStatus
                active={!options && !!s.project_id && !sourceError}
              />
            )}
            {(error || sourceError) && (
              <p className="error-text" role="alert">
                {t(error || sourceError)}
              </p>
            )}
          </div>
          <div className="ms-foot">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={onClose}
            >
              {t("取消")}
            </Button>
            <Button
              size="sm"
              type="submit"
              disabled={busy || (action === "move" && !offset)}
            >
              {t(action === "create" ? "创建里程碑" : "确认保存")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
