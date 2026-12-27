"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import {
  Activity,
  CalendarClock,
  Check,
  Clock3,
  RefreshCw,
  Settings2,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import {
  digestActive,
  digestIssue,
  digestTiles,
  modules,
  moduleKeys,
  type DigestBoard,
  type Module,
} from "@/lib/activity-digest";
import { ApiError, request, type Meta } from "@/lib/types";
import { budgetLabel } from "@/lib/assistant-access";
import { useAssistant } from "./assistant-provider";
import { useI18n } from "./i18n-provider";
import { Button } from "./ui/button";
import { SelectMenu } from "./ui/select-menu";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "./ui/dialog";
import { LoadingStatus } from "./ui/loading-status";
import { DigestRunDetails, DigestWarning } from "./digest-run";
import { DigestDeck } from "./digest-deck";

const endpoint = "/assistant/activity-digest";
export function ActivityDigest({
  meta,
  header,
}: {
  meta: Meta;
  header: HTMLElement | null;
}) {
  const ai = useAssistant();
  const { t, date, timeZone, locale } = useI18n();
  const demo = meta.mode === "local-demo";
  const [board, setBoard] = useState<DigestBoard>();
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const [details, setDetails] = useState(false);
  const [settings, setSettings] = useState(false);
  const [filter, setFilter] = useState<Module | "all">("all");
  const selectedModule = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    selectedModule.current?.scrollIntoView({
      block: "nearest", inline: "nearest",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  }, [filter]);
  const [choice, setChoice] = useState("");
  const [trigger, setTrigger] = useState("manual"),
    [daily, setDaily] = useState(false),
    [clock, setClock] = useState("09:00");
  const verified = ai.configs.filter((c) => c.verified_at && c.model);
  const saved = board?.settings.config_id
    ? verified.find(
        (c) =>
          c.id === board.settings.config_id &&
          c.revision === board.settings.config_revision,
      )
    : (verified.find((c) => c.id === ai.configID) ?? verified[0]);
  const model = settings
    ? (verified.find((c) => c.id === choice) ?? saved)
    : saved;
  const enabled = !!model && ai.configured;
  const generation = useRef(0);
  const headers = useMemo(
    () => ({
      "X-CoFlow-CLI-User": meta.current_user,
      "X-CoFlow-CLI-Team": meta.team.id,
    }),
    [meta.current_user, meta.team.id],
  );
  const lastBoardRead = useRef(0);
  const load = useCallback(
    async (poll?: DigestBoard["run"]) => {
      if (demo) return;
      const version = ++generation.current;
      setReading(true);
      try {
        // Between saved batches only the progress text can change.
        // Periodically revalidate permissions even when a model call is slow.
        if (poll && Date.now() - lastBoardRead.current < 30000) {
          const { run } = await request<Pick<DigestBoard, "run">>(
            endpoint + "?progress=1",
            { headers, cache: "no-store" },
          );
          if (version !== generation.current) return;
          if (
            run?.id === poll.id &&
            run.done === poll.done &&
            run.saved === poll.saved &&
            digestActive(run)
          ) {
            setBoard((current) => current && { ...current, run });
            setError("");
            return;
          }
        }
        const value = await request<DigestBoard>(endpoint, {
          headers,
          cache: "no-store",
        });
        if (version === generation.current) {
          lastBoardRead.current = Date.now();
          setBoard(value);
          setError("");
        }
      } catch (e) {
        if (version === generation.current) {
          if (e instanceof ApiError && [401, 403, 409].includes(e.status)) {
            setBoard(undefined);
            setSettings(false);
          }
          setError((e as Error).message);
        }
      } finally {
        if (version === generation.current) setReading(false);
      }
    },
    [demo, headers],
  );
  const run = board?.run;
  const publishDigest = ai.publishDigest;
  useEffect(() => {
    if (run !== undefined) publishDigest(run);
  }, [run, publishDigest]);
  const running = !!board?.pending || digestActive(run);
  useEffect(() => {
    void load();
    return () => {
      generation.current++;
    };
  }, [load]);
  useEffect(() => {
    if (demo || busy || settings || reading) return;
    const refresh = (poll = false) => {
      if (
        !document.hidden &&
        !document.querySelector('[role="dialog"]:not(.digest-run-dialog)')
      )
        void load(poll && running ? run : undefined);
    };
    const timer = window.setInterval(
      () => refresh(true),
      running ? 2500 : 30000,
    );
    const onFocus = () => refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [run, running, load, busy, settings, demo, reading]);
  // On first entry only. The API claims the login atomically across tabs.
  const entered = useRef(false);
  useEffect(() => {
    if (!board || !ai.ready || entered.current || busy || running) return;
    entered.current = true;
    if (!board.entry_due || !enabled || !saved) return;
    setBusy(true);
    void request(endpoint + "/run", {
      method: "POST",
      headers,
      body: JSON.stringify({
        entry: true,
        config_id: saved.id,
        config_revision: saved.revision,
      }),
    })
      .then(() => load())
      .catch((e) => setError(e.message))
      .finally(() => setBusy(false));
  }, [ai.ready, board, busy, enabled, headers, load, running, saved]);
  async function mutate(path: string, body: unknown) {
    if (busy) return;
    setBusy(true);
    setError("");
    generation.current++;
    setReading(false);
    try {
      await request(endpoint + path, {
        method: path === "/run" || path === "/stop" ? "POST" : "PUT",
        body: JSON.stringify(body),
        headers,
      });
      setSettings(false);
      await load();
    } catch (e) {
      if (path === "/stop") setDetails(false);
      if (e instanceof ApiError && e.status === 409) await load();
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const config = {
    config_id: model?.id || "",
    config_revision: model?.revision || 0,
  };
  const start = (module?: Module) => mutate("/run", { ...config, module });
  const review = async (id: string, read: boolean) => {
    const version = ++generation.current;
    setReading(false);
    await request(endpoint + "/review", {
      method: "PUT",
      headers,
      body: JSON.stringify({ id, read }),
    });
    if (version !== generation.current) {
      await load();
      return;
    }
    setBoard(
      (b) =>
        b && {
          ...b,
          reviewed: read
            ? [...new Set([...b.reviewed, id])]
            : b.reviewed.filter((i) => i !== id),
        },
    );
  };
  const tiles = useMemo(
    () => (board ? digestTiles(board, filter) : []),
    [board, filter],
  );
  function selectModule(id: Module | "all") {
    if (id === filter) return;
    if (
      document.startViewTransition &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      document.startViewTransition(() => flushSync(() => setFilter(id)));
    } else {
      setFilter(id);
    }
  }
  const failed = run?.failed ?? [];
  const retryable =
    run?.state === "failed" ||
    run?.state === "partial" ||
    run?.state === "stopped";
  const ready = demo || (ai.ready && !!board);
  const stamp = (s: string) =>
    date(s, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  const sections = Object.values(board?.sections ?? {}).sort(
    (a, b) => Date.parse(b.updated) - Date.parse(a.updated),
  );
  const updated = filter === "all" ? sections[0] : board?.sections[filter];
  const mixed =
    filter === "all" &&
    updated &&
    sections.some(
      (part) => part.from !== updated.from || part.to !== updated.to,
    );
  const openSettings = () => {
    setChoice("");
    setTrigger(
      board?.settings.entry
        ? "entry"
        : board?.settings.login
          ? "login"
          : "manual",
    );
    setDaily(!!board?.settings.daily);
    setClock(board?.settings.clock || "09:00");
    setError("");
    setSettings(true);
  };
  const invalidConfig = !!board?.settings.config_id && !saved;
  const stale = moduleKeys.filter((id) => board?.sections[id]?.stale);
  const step = run?.batches?.find((b) => b.state === "running");
  const progressText =
    step && run?.state === "running"
      ? t("{module} · 第 {index}/{total} 批", {
          module: t(modules[step.module]),
          index: step.index,
          total:
            run.batches?.filter((b) => b.module === step.module).length ?? 0,
        })
      : run?.state === "running"
        ? t("正在总结 {module} · {done}/{total}", {
            module: run.current ? t(modules[run.current]) : t("准备数据"),
            done: run.done,
            total: run.modules.length,
          })
        : t("已排队");
  return (
    <section className="activity-digest" aria-label={t("AI 总结")}>
      {header &&
        !demo &&
        createPortal(
          <>
            <LoadingStatus active={!!board && (reading || running || busy)} />
            <Button
              variant="outline"
              size="sm"
              title={t("总结设置")}
              aria-label={t("总结设置")}
              disabled={!board}
              onClick={openSettings}
            >
              <Settings2 />
              <span>{t("总结设置")}</span>
            </Button>
            <Button
              size="sm"
              title={saved?.model}
              disabled={!ready || busy || running || !saved || !ai.configured}
              onClick={() => void start()}
            >
              <Sparkles />
              {running ? t("生成中…") : t("立即总结")}
            </Button>
          </>,
          header,
        )}
      {board && (
        <Dialog
          open={settings}
          onOpenChange={(v) => {
            if (!busy) setSettings(v);
          }}
        >
          <DialogContent className="info-dialog digest-settings">
            <DialogTitle className="modal-title">{t("总结设置")}</DialogTitle>
            <DialogDescription>
              {t(
                "总结仅自己可见。生成时会将当前空间可见的内容摘录、项目和成员名称发送至所选模型，可能产生费用。",
              )}
            </DialogDescription>
            <label>
              {t("AI 模型")}
              <SelectMenu
                variant="field"
                label={t("AI 模型")}
                value={model?.id || ""}
                onOpen={() => { if (!demo && ai.ready) void ai.refresh(true); }}
                onChange={setChoice}
                disabled={!verified.length}
                options={[
                  ...(model ? [] : [{
                    value: "",
                    label: t(verified.length
                      ? "请重新选择已验证的 AI 模型"
                      : "请先配置并验证模型"),
                  }]),
                  ...verified.map((c) => ({
                    value: c.id,
                    label: `${c.name} · ${c.model}`,
                    description: budgetLabel(c, t),
                  })),
                ]}
              />
            </label>
            <label>
              {t("自动总结")}
              <SelectMenu
                variant="field"
                label={t("自动总结")}
                value={trigger}
                onChange={setTrigger}
                options={[
                  { value: "manual", label: t("关闭") },
                  { value: "login", label: t("登录时自动总结"), disabled: !enabled },
                  { value: "entry", label: t("每次登录后首次进入总结页时"), disabled: !enabled },
                ]}
              />
              <small>
                {t("汇总上次登录到本次登录之间的变化。首次登录回看 24 小时。")}
              </small>
            </label>
            <label className="digest-check">
              <input
                type="checkbox"
                checked={daily}
                disabled={!enabled && !daily}
                onChange={(e) => setDaily(e.target.checked)}
              />
              <span>
                {t("每日定时总结")}
                <small>
                  {t(
                    "从上次成功的定时总结接续，首次回看 24 小时。关闭网页后仍会运行。",
                  )}
                </small>
              </span>
            </label>
            {daily && (
              <label className="digest-clock">
                {timeZone}
                <input
                  type="time"
                  value={clock}
                  onChange={(e) => setClock(e.target.value)}
                />
              </label>
            )}
            {error && (
              <p role="alert" className="error-text">
                {t(error)}
              </p>
            )}
            <div className="digest-setting-actions">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSettings(false);
                  ai.openSettings("personal");
                }}
              >
                {t("个人 AI 设定")}
              </Button>
              <Button
                size="sm"
                disabled={
                  busy ||
                  (daily && !clock) ||
                  (!enabled && (trigger !== "manual" || daily))
                }
                onClick={() =>
                  void mutate("/settings", {
                    ...config,
                    revision: board.settings.revision,
                    zone: timeZone,
                    clock: clock || "09:00",
                    login: trigger === "login",
                    entry: trigger === "entry",
                    daily,
                  })
                }
              >
                {t("保存")}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
      {!settings && error && (
        <p role="alert" className="digest-warning">
          {t(error)} <button onClick={() => void load()}>{t("重试")}</button>
        </p>
      )}
      {!ready && !error ? (
        <div className="digest-skeleton" aria-busy="true">
          {[1, 2, 3].map((n) => (
            <div key={n} />
          ))}
        </div>
      ) : demo || (!enabled && ready && !sections.length && !invalidConfig) ? (
        <div className="digest-empty">
          <Sparkles />
          <h2>{t("AI 总结")}</h2>
          <p>
            {t(
              demo
                ? "演示空间不会调用真实模型。请在团队空间配置 AI 后使用。"
                : "配置并验证 API Key 和模型后，即可总结登录期间的变化。",
            )}
          </p>
          {!demo && (
            <Button size="sm" onClick={() => ai.openSettings("personal")}>
              {t("配置 AI")}
            </Button>
          )}
        </div>
      ) : (
        board && (
          <>
            <div className="digest-range">
              <div>
                <Clock3 size={14} />
                <strong>
                  {mixed
                    ? t("各模块更新区间不同")
                    : updated && filter === "attention"
                      ? t("当前快照") + " · " + stamp(updated.updated)
                      : updated
                        ? stamp(updated.from) + " – " + stamp(updated.to)
                        : board.previous
                          ? t("上次登录至今")
                          : t("首次登录回看 24 小时")}
                </strong>
                <span className="digest-model">{saved?.model}</span>
              </div>
              <div aria-live="polite">
                {running ? (
                  progressText
                ) : (
                  <>
                    {board.settings.entry && (
                      <span>
                        <Check size={13} />
                        {t("进入时总结")}
                      </span>
                    )}
                    {board.settings.login && (
                      <span>
                        <Check size={13} />
                        {t("登录自动总结")}
                      </span>
                    )}
                    {board.next && (
                      <span>
                        <CalendarClock size={13} />
                        {stamp(board.next)}
                      </span>
                    )}
                  </>
                )}
                {run && (
                  <button
                    className="digest-log-toggle"
                    aria-label={t("总结执行记录")}
                    onClick={() => setDetails(true)}
                  >
                    <Activity size={14} />
                    <span>{t("执行记录")}</span>
                  </button>
                )}
              </div>
            </div>
            {run && (
              <DigestRunDetails
                run={run}
                open={details}
                onOpenChange={setDetails}
                onStop={() => void mutate("/stop", { id: run.id })}
                busy={busy}
              />
            )}
            {(invalidConfig || !enabled || stale.length > 0 || retryable) &&
              !running && (
                <div className="digest-warning" role="alert">
                  <TriangleAlert size={14} />
                  {invalidConfig || !enabled ? (
                    t("请重新选择已验证的 AI 模型")
                  ) : retryable ? (
                    <DigestWarning run={run} />
                  ) : (
                    t("部分来源已变化，相关卡片已隐藏，请更新对应模块。")
                  )}
                  {enabled && !invalidConfig && run?.error === "team_budget" && (
                    <button onClick={openSettings}>{t("总结设置")}</button>
                  )}
                  {enabled &&
                    !invalidConfig &&
                    (run?.error === "task_tokens" ||
                      run?.error === "usage_missing") && (
                      <button onClick={() => ai.openSettings("personal")}>
                        {t("AI 设置")}
                      </button>
                    )}
                  <button
                    disabled={busy}
                    onClick={
                      invalidConfig || !enabled
                        ? openSettings
                        : retryable
                          ? () =>
                              void mutate("/run", {
                                ...config,
                                retry_id: run.id,
                              })
                          : () => void start(stale[0])
                    }
                  >
                    {t(
                      invalidConfig || !enabled
                        ? "总结设置"
                        : retryable &&
                            (run.batches?.length || run.state === "stopped")
                          ? "继续未完成部分"
                          : "重试",
                    )}
                  </button>
                </div>
              )}
            <div className="digest-filters">
              <div
                className="digest-modules"
                role="group"
                aria-label={t("总结模块")}
              >
                {(["all", ...moduleKeys] as const).map((id) => {
                  const total =
                    id === "all"
                      ? Object.values(board.sections).reduce(
                          (n, s) => n + s.cards.length,
                          0,
                        )
                      : board.sections[id]?.cards.length;
                  const bad =
                    id !== "all" &&
                    (failed.includes(id) ||
                      board.sections[id]?.stale ||
                      (!running &&
                        (board.sections[id]?.partial ||
                          (retryable && digestIssue(run).module === id))));
                  return (
                    <button
                      key={id}
                      ref={filter === id ? selectedModule : undefined}
                      aria-pressed={filter === id}
                      onClick={() => selectModule(id)}
                    >
                      {id === "all" ? t("全部") : t(modules[id])}
                      {bad ? (
                        <TriangleAlert size={12} />
                      ) : (
                        total !== undefined && (
                          <small>{total.toLocaleString(locale)}</small>
                        )
                      )}
                    </button>
                  );
                })}
              </div>
              {filter !== "all" && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy || running || !enabled}
                  onClick={() => void start(filter)}
                >
                  <RefreshCw />
                  {t("仅更新此模块")}
                </Button>
              )}
            </div>
            {tiles.length ? (
              <DigestDeck
                key={filter}
                items={tiles}
                reviewed={board.reviewed}
                onReview={review}
                headers={headers}
                meta={meta}
              />
            ) : running ? (
              <div className="digest-skeleton" aria-busy="true">
                {[1, 2, 3].map((n) => (
                  <div key={n} />
                ))}
              </div>
            ) : (
              <div className="digest-empty">
                <Sparkles />
                <h2>
                  {t(updated ? "此范围暂无总结卡片" : "回顾离开期间的变化")}
                </h2>
                <p>
                  {t(
                    updated
                      ? "选择其他模块，或更新此模块查看最新变化。"
                      : "按模块梳理重点、风险、待回应事项和缺失的进展。立即总结会更新到当前时间。",
                  )}
                </p>
                {!updated && (
                  <button className="report-text-link" onClick={openSettings}>
                    {t("设置自动总结")}
                  </button>
                )}
              </div>
            )}
          </>
        )
      )}
    </section>
  );
}
