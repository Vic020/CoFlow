import { assertRunIdentity, ownsDispatch, Waiting } from "./core.mjs";

const acquisitionFailure =
  "The job was not acquired by Runner of type hosted even after multiple attempts";
const maxRetries = 2;
const positive = (n) => Number.isSafeInteger(n) && n > 0;
const packageJobs = new Map([
  ["macos-15", "package (macos-15, macos-arm64)"],
  ["ubuntu-24.04", "package (ubuntu-24.04, linux-amd64)"],
]);

// A capacity notice alone can accompany a real test failure. Require GitHub's
// acquisition failure on the one job that never received a runner or ran a step.
async function unassignedJob(gh, repo, run, packaging) {
  const { jobs, total_count } = await gh([
    "api",
    `${repo}/actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`,
  ]);
  if (
    !Array.isArray(jobs) ||
    jobs.length !== total_count ||
    jobs.some(
      (j) =>
        j.status !== "completed" ||
        j.run_id !== run.id ||
        j.head_sha !== run.head_sha ||
        (packaging && j.name === "publish" && j.conclusion !== "skipped"),
    )
  )
    return;
  const failed = jobs.filter(
    (j) =>
      j.conclusion !== "success" &&
      !(j.conclusion === "skipped" && (!packaging || j.name === "publish")),
  );
  if (failed.length !== 1) return;
  const job = failed[0];
  if (
    !positive(job.id) ||
    job.run_attempt !== run.run_attempt ||
    !["cancelled", "failure"].includes(job.conclusion) ||
    !(job.runner_id === 0 || job.runner_id === null) ||
    !Array.isArray(job.steps) ||
    job.steps.length ||
    !Array.isArray(job.labels) ||
    job.labels.length !== 1 ||
    !packageJobs.has(job.labels[0]) ||
    (packaging && packageJobs.get(job.labels[0]) !== job.name) ||
    job.check_run_url?.toLowerCase() !==
      `https://api.github.com/${repo}/check-runs/${job.id}`.toLowerCase()
  )
    return;
  const annotations = await gh(["api", `${repo}/check-runs/${job.id}/annotations?per_page=100`]);
  if (!Array.isArray(annotations) || annotations.length >= 100) return;
  const failures = annotations.filter((a) => a.annotation_level === "failure");
  if (failures.length === 1 && failures[0].message === acquisitionFailure) return job.id;
}

// Invoked only by an executing, reviewed profile. Returning leaves the original
// failed run intact for assertRun. A retry never constitutes success.
export async function retryUnassignedJob({ stage, run, state, gh, save, beforeRetry }) {
  const packaging = stage === "cli";
  const target = stage === "docs_ci" ? state.completed.docs?.sha : state.sha;
  const record = packaging ? state.workflows["cli-release"] : state[stage];
  if (
    !["ci", "docs_ci", "cli"].includes(stage) ||
    state.completed[stage] ||
    !target ||
    !positive(run.id) ||
    !positive(run.run_attempt) ||
    record?.id !== run.id ||
    (packaging && !ownsDispatch(record, run)) ||
    run.status !== "completed" ||
    run.conclusion !== "failure" ||
    run.repository?.full_name?.toLowerCase() !== state.repository.toLowerCase()
  )
    return;
  const identity = packaging
    ? { workflow: "cli-release.yml" }
    : { workflow: "ci.yml", event: "push" };
  assertRunIdentity(run, target, identity);
  const retries = state.runner_retries ?? [];
  const prior = retries.find((r) => r.run_id === run.id && r.attempt === run.run_attempt);
  if (prior) {
    // A stale list response or a lost POST acknowledgement must never cause a second POST.
    if (Date.now() - Date.parse(prior.requested_at) < 120000)
      throw new Waiting("Waiting for the recorded runner retry.");
    throw Error("Runner retry is unconfirmed. Inspect the recorded Actions run.");
  }
  const repo = "repos/" + state.repository;
  const job = await unassignedJob(gh, repo, run, packaging);
  if (!job) return;
  if (run.run_attempt > maxRetries || retries.filter((r) => r.stage === stage).length >= maxRetries)
    throw Error("Runner retry limit reached. Inspect the recorded Actions run.");

  await beforeRetry(target);
  const current = await gh(["api", `${repo}/actions/runs/${run.id}`]);
  assertRunIdentity(current, target, identity);
  if (
    current.id !== run.id ||
    current.repository?.full_name !== run.repository.full_name ||
    (packaging && !ownsDispatch(record, current))
  )
    throw Error("Workflow identity changed before retry.");
  if (
    current.status !== "completed" ||
    current.run_attempt !== run.run_attempt ||
    current.conclusion !== run.conclusion
  )
    throw new Waiting("Workflow attempt changed. Checking the original run again.");

  state.runner_retries = [
    ...retries,
    {
      stage,
      run_id: run.id,
      attempt: run.run_attempt,
      job_id: job,
      requested_at: new Date().toISOString(),
    },
  ];
  save();
  try {
    await gh(["api", `${repo}/actions/jobs/${job}/rerun`, "--method", "POST"], false);
  } catch {
    throw new Waiting("Runner retry response uncertain. Checking the recorded run.");
  }
  throw new Waiting("Runner retry requested. Waiting for the original run.");
}
