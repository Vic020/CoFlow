import { Waiting } from "./core.mjs";

const stages = {
  preflight: "预检",
  checks: "本地检查",
  push: "推送",
  ci: "源码 CI",
  release: "发布",
  cli: "CLI",
  images: "镜像",
  pages: "Pages",
  server: "正式站",
  verify: "双站验收",
  docs: "验收记录",
  docs_ci: "验收 CI",
  report: "双空间上报",
};
const statuses = {
  running: "进行中",
  waiting: "等待中",
  failed: "失败",
  completed: "完成",
  interrupted: "已中断",
};

// Only expose known reason codes and our own instructions. Hook text may contain team data.
const guidance = {
  NEW_REPORTING_DAY: "按上报日查重，复用原任务并核对跨日回执",
  DAY_REPORT_CONFLICT: "核对当日已有简报和来源，保留人工修改",
  INTENT_CHANGED: "核对原请求及回执，避免重复上报",
  BINDING_CHANGED: "核对原空间、成员与项目绑定",
  REVIEW_CHANGED: "重新核对简报和任务修订",
  TASK_REVIEW: "核对任务负责人、阻塞与验收要求",
  FEEDBACK_OR_LOCK: "先审查新增反馈或人工锁定",
  PLANS_CHANGED: "重新核对未完成任务和排期",
  GANTT_MISMATCH: "按任务 ID 复核甘特与排期",
  HTTP_404: "核对原记录和服务端条件上报支持",
  HTTP_405: "核对服务端条件上报支持，保留写入条件",
  HTTP_409: "回读冲突记录，保留人工修改",
  REPORT_TIMESTAMP: "重新核对预审简报的更新时间",
  READBACK: "逐空间核对实际回执，保留成功一侧",
  REPORT_DATE: "核对上报日期和两个空间的当日记录",
  LOCAL_CHECKPOINT: "补齐本地完成记录，续跑不会重发",
  SERVER_UNCONFIRMED: "先核对远端回执、运行镜像和健康状态",
  RUNNER_RETRY: "跟踪原工作流的重试结果",
  RETRY_UNCONFIRMED: "核对已提交的重试请求，避免重复触发",
  RETRY_LIMIT: "构建机重试次数已用完，检查原作业",
  DISPATCH_UNCONFIRMED: "核对触发回执和原工作流身份",
  WORKFLOW_FAILED: "检查失败作业及步骤",
  GH_NETWORK: "检查到 GitHub 的网络和代理，恢复后续跑",
  GH_TIMEOUT: "GitHub 查询超时，核对原工作流后续跑",
  GH_SERVER: "GitHub 服务异常，恢复后续跑",
  GH_RATE_LIMIT: "等待 GitHub API 限流解除后续跑",
  GH_AUTH: "用 gh auth status 核对 GitHub 登录状态",
  GH_FORBIDDEN: "核对当前账号的仓库和 Actions 访问权限",
  GH_NOT_FOUND: "核对仓库、工作流和运行编号是否可见",
  GH_INVALID_RESPONSE: "核对 GitHub CLI 版本和查询返回格式",
  GH_UNAVAILABLE: "检查后台环境中的 gh 安装和 PATH",
  GH_QUERY_FAILED: "核对 GitHub 查询参数和原工作流状态",
  REMOTE_PENDING: "查看原工作流，按原计划续跑",
  REMOTE_QUEUED: "工作流仍在排队，跟踪原运行",
  REMOTE_RUNNING: "工作流仍在执行，跟踪原运行",
  INTERRUPTED: "检查锁和未确认的远端操作后恢复",
  STAGE_FAILED: "检查本阶段的私有回执",
};

export function deliveryFailure(receipt) {
  const error = Error("Delivery review failed. Check delivery-error.json.");
  const code = receipt.reason;
  for (const key of ["reports", "rollover_spaces"])
    if ([0, 1, 2].includes(receipt[key])) error[key] = receipt[key];
  if (
    typeof code === "string" &&
    Object.hasOwn(guidance, code) &&
    /^(NEW_REPORTING_DAY|REPORT_DATE|REPORT_TIMESTAMP|DAY_|INTENT_|BINDING_|REVIEW_|TASK_|FEEDBACK_|PLANS_|GANTT_|HTTP_)/.test(
      code,
    )
  )
    error.reason = code;
  else if (typeof code === "string" && code.endsWith("READBACK"))
    error.reason = "READBACK";
  return error;
}

export function issueFor(error) {
  const text = error.message ?? "";
  const waiting = error instanceof Waiting;
  let reason = "STAGE_FAILED";
  if (typeof error.reason === "string" && Object.hasOwn(guidance, error.reason))
    reason = error.reason;
  else if (/^Runner retry limit/.test(text)) reason = "RETRY_LIMIT";
  else if (/^Runner retry is unconfirmed/.test(text))
    reason = "RETRY_UNCONFIRMED";
  else if (
    /dispatch.*(uncertain|unconfirmed|lacks)|multiple matching/i.test(text)
  )
    reason = "DISPATCH_UNCONFIRMED";
  else if (/^Workflow failed/.test(text)) reason = "WORKFLOW_FAILED";
  else if (waiting)
    reason = /runner retry/i.test(text) ? "RUNNER_RETRY" : "REMOTE_PENDING";
  return { status: waiting ? "waiting" : "failed", reason };
}

export function progressInfo(job) {
  const issues = job.issues ?? {};
  const active = Object.keys(job.active ?? {});
  const seconds = {};
  for (const stage of job.stages) {
    const start = job.active?.[stage];
    const elapsed = job.elapsed_ms?.[stage];
    if (elapsed === undefined && !start) continue;
    const now =
      job.status === "running" ? Date.now() : Date.parse(job.updated_at);
    seconds[stage] = Math.round(
      ((elapsed ?? 0) + (start ? Math.max(0, now - start) : 0)) / 1000,
    );
  }
  const primary =
    Object.values(issues).find((x) => x.status === "failed") ??
    issues[job.stage] ??
    Object.values(issues)[0];
  let reason = job.repair_pending
    ? "LOCAL_CHECKPOINT"
    : job.status === "interrupted"
      ? "INTERRUPTED"
      : primary?.reason;
  if (!reason && ["failed", "waiting"].includes(job.status))
    reason = job.status === "waiting" ? "REMOTE_PENDING" : "STAGE_FAILED";
  const manual = [
    "DAY_REPORT_CONFLICT",
    "HTTP_409",
    "REVIEW_CHANGED",
    "FEEDBACK_OR_LOCK",
    "BINDING_CHANGED",
    "TASK_REVIEW",
    "INTENT_CHANGED",
  ];
  const recovery = !reason
    ? undefined
    : manual.includes(reason)
      ? "human_review"
      : job.status === "running" && primary?.status === "waiting"
        ? "automatic"
        : "agent_review";
  return {
    active: job.status === "running" && active.length ? active : undefined,
    issues: Object.keys(issues).length ? issues : undefined,
    reason,
    recovery,
    next_step:
      recovery === "automatic"
        ? reason?.startsWith("GH_")
          ? "后台正在重试 GitHub 查询"
          : "后台继续跟踪原工作流"
        : guidance[reason],
    elapsed_seconds: Object.keys(seconds).length ? seconds : undefined,
    delivery: job.delivery,
    ...(job.local_sync === false && {
      local_warning: "验收时本地未快进，请保留工作区改动并核对验收提交",
    }),
  };
}

export function headline(summary) {
  const { version, status, progress, stage, next_step } = summary;
  return [
    "CoFlow v" + version,
    progress,
    statuses[status],
    status !== "completed" && stages[stage],
    next_step,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function brief(job, summary) {
  const lines = [headline(summary)];
  const groups = [
    ["checks", "push", "ci", "release"],
    ["cli", "images", "pages"],
    ["server", "verify"],
    ["docs", "docs_ci"],
    ["report"],
  ];
  for (const group of groups) {
    const done = [],
      pending = [];
    for (const stage of group) {
      const runner = job.runner_retries?.[stage];
      const query = job.github_retries?.[stage];
      const retries = [
        query && "查询重试 " + query + " 次",
        runner && "作业重跑 " + runner + " 次",
      ].filter(Boolean);
      const label = stages[stage] + (retries.length ? "（" + retries.join("，") + "）" : "");
      const issue = summary.issues?.[stage];
      if (issue) {
        const id = summary.runs?.[stage === "cli" ? "cli-release" : stage];
        const state =
          { REMOTE_QUEUED: "排队中", REMOTE_RUNNING: "执行中" }[issue.reason] ??
          issue.reason;
        pending.push(
          (issue.status === "failed" ? "✗ " : "… ") +
            label +
            " · " +
            state +
            (id ? " #" + id : ""),
        );
      } else if (job.done.includes(stage)) done.push(label);
      else if (summary.active?.includes(stage)) pending.push("… " + label);
    }
    if (done.length) lines.push("✓ " + done.join(" / "));
    lines.push(...pending);
  }
  const slow = Object.entries(summary.elapsed_seconds ?? {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);
  if (slow.length)
    lines.push(
      "耗时较长 · " +
        slow.map(([s, n]) => stages[s] + " " + n + "s").join(" / "),
    );
  if (summary.delivery?.reports !== undefined)
    lines.push("已核验简报 " + summary.delivery.reports + "/2");
  if (summary.delivery?.rollover_spaces)
    lines.push("跨日上报 · " + summary.delivery.rollover_spaces + " 个空间");
  if (summary.local_warning)
    lines.push(summary.local_warning + " " + job.docs_sha?.slice(0, 12));
  return lines.join("\n");
}
