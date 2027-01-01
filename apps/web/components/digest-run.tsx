"use client";

import {
  Activity,
  CheckCircle2,
  Circle,
  LoaderCircle,
  TriangleAlert,
} from "lucide-react";
import {
  digestActive,
  digestStatuses,
  digestIssue,
  modules,
  type DigestRun,
  type DigestStatus,
} from "@/lib/activity-digest";
import { useI18n } from "./i18n-provider";
import { modelToolFailures } from "@/lib/assistant";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "./ui/dialog";
import { Button } from "./ui/button";

const reasons: Record<string, string> = {
  ...modelToolFailures,
  config_changed: "模型配置或自动总结授权已变化",
  timeout: "等待模型回复超时",
  output_length: "模型输出被截断",
  invalid_summary: "模型未返回完整的总结卡片",
  invalid_response: "模型回复格式无效",
  network: "无法连接模型服务",
  team_budget: "团队 AI 配置本月调用次数已用尽，请切换配置或联系管理员",
  task_tokens: "已达到个人任务用量上限",
  usage_missing: "模型未返回用量，已暂停后续调用以保护个人预算",
  interrupted: "后台任务已中断",
  stopped: "已停止",
  http_401: "模型服务拒绝了凭证",
  http_403: "模型服务拒绝了访问",
  http_429: "模型服务限流，请稍后重试",
  unknown: "未记录具体失败原因",
};
function reason(code: string, t: ReturnType<typeof useI18n>["t"]) {
  if (/^http_[45]\d\d$/.test(code))
    return t(reasons[code] || "模型服务返回错误") + " · HTTP " + code.slice(5);
  return t(reasons[code] || reasons.unknown);
}
export function DigestWarning({ run }: { run: DigestStatus }) {
  const { t } = useI18n();
  const issue = digestIssue(run);
  return (
    <span>
      {issue.module && t(modules[issue.module]) + " · "}
      {reason(issue.code, t)}
      {issue.other > 0 &&
        " · " + t("另有 {count} 个模块失败", { count: issue.other })}
      {run.saved
        ? " · " + t("已保留 {count} 批结果", { count: run.saved })
        : ""}
    </span>
  );
}

export function DigestRunDetails({
  run,
  open,
  onOpenChange,
  onStop,
  busy,
}: {
  run: DigestRun;
  open: boolean;
  onOpenChange: (value: boolean) => void;
  onStop: () => void;
  busy: boolean;
}) {
  const { t, locale, date } = useI18n();
  const active = digestActive(run);
  const stamp = (time: string) =>
    date(time, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  const seconds = new Intl.NumberFormat(locale, {
    style: "unit",
    unit: "second",
    maximumFractionDigits: 1,
  });
  const steps = run.batches || [];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="info-dialog digest-run-dialog">
        <header>
          <DialogTitle className="modal-title">
            <Activity size={18} />
            {t("总结执行记录")}
          </DialogTitle>
          <DialogDescription>
            {stamp(run.from)} – {stamp(run.to)}
          </DialogDescription>
        </header>
        <div className="digest-run-overview" aria-live="polite">
          <strong>{t(digestStatuses[run.state])}</strong>
          <span>
            {t("已处理 {done}/{total} 个模块", {
              done: run.done,
              total: run.modules.length,
            })}
          </span>
          {!!run.tokens && (
            <span>{run.tokens.toLocaleString(locale)} tokens</span>
          )}
        </div>
        <div className="digest-run-list">
          {run.modules.map((module, i) => {
            const batches = steps.filter((s) => s.module === module);
            const done = batches.filter(
              (s) => s.state === "done" || s.state === "reused",
            ).length;
            const failed =
              (i === run.done && !!run.error && run.state !== "stopped") ||
              run.failed?.includes(module) ||
              batches.some((s) => s.state === "failed");
            const current = i === run.done;
            const state = failed
              ? "failed"
              : i < run.done
                ? "done"
                : current && active
                  ? run.state
                  : !active
                    ? "stopped"
                    : "queued";
            const Icon =
              state === "failed"
                ? TriangleAlert
                : state === "done"
                  ? CheckCircle2
                  : state === "running"
                    ? LoaderCircle
                    : Circle;
            return (
              <section key={module}>
                <h3 data-state={state}>
                  <Icon
                    size={15}
                    className={state === "running" ? "animate-spin" : ""}
                  />
                  {t(modules[module])}
                  <small>
                    {batches.length
                      ? t("{done}/{total} 批已保存", {
                          done,
                          total: batches.length,
                        })
                      : t(digestStatuses[state])}
                  </small>
                </h3>
                {batches.map((s) => {
                  const status =
                    !active && (s.state === "running" || s.state === "queued")
                      ? "stopped"
                      : s.state;
                  const compact = s.events?.find((e) => e.phase === "compact");
                  return (
                    <div
                      key={s.index}
                      className="digest-batch"
                      data-state={status}
                    >
                      <span>
                        {t("第 {index} 批 · {count} 条", {
                          index: s.index,
                          count: s.count,
                        })}
                      </span>
                      <span>{t(digestStatuses[status])}</span>
                      <small>
                        {[
                          s.elapsed_ms && seconds.format(s.elapsed_ms / 1000),
                          s.tokens &&
                            s.tokens.toLocaleString(locale) + " tokens",
                          s.attempts &&
                            s.attempts > 1 &&
                            t("调用 {count} 次", { count: s.attempts }),
                          compact &&
                            t(
                              compact.state === "output_length"
                                ? "截断后精简重试"
                                : "格式异常后重试",
                            ),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                      {s.error && <p>{reason(s.error, t)}</p>}
                    </div>
                  );
                })}
                {((current &&
                  run.error &&
                  !batches.some((b) => b.error === run.error)) ||
                  (failed && !batches.length)) && (
                  <p>
                    {reason(current ? run.error || "unknown" : "unknown", t)}
                  </p>
                )}
              </section>
            );
          })}
        </div>
        {active && (
          <footer>
            <small>
              {t("停止后保留已保存的卡片。当前模型调用仍可能计费。")}
            </small>
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={onStop}
            >
              {t("停止生成")}
            </Button>
          </footer>
        )}
      </DialogContent>
    </Dialog>
  );
}
