import assert from "node:assert/strict";
import test from "node:test";
import { Waiting, workflow } from "./release/core.mjs";
import { safeFailure } from "./release/pipeline.mjs";
import { retryUnassignedJob } from "./release/runner-retry.mjs";

function fixture(stage = "ci") {
  const repository = "example/project";
  const sha = "a".repeat(40);
  const repo = "repos/" + repository;
  const cli = stage === "cli";
  const run = {
    id: 12,
    run_attempt: 1,
    status: "completed",
    conclusion: "failure",
    repository: { full_name: repository },
    head_sha: sha,
    head_branch: "main",
    event: cli ? "workflow_dispatch" : "push",
    path: cli ? ".github/workflows/cli-release.yml" : ".github/workflows/ci.yml",
  };
  const job = {
    run_id: run.id,
    run_attempt: 1,
    head_sha: sha,
    status: "completed",
    name: cli ? "package (macos-15, macos-arm64)" : "cli (macos-15)",
    id: 23,
    labels: ["macos-15"],
    runner_id: 0,
    steps: [],
    conclusion: "cancelled",
    check_run_url: "https://api.github.com/" + repo + "/check-runs/23",
  };
  const jobs = { jobs: [job], total_count: 1 };
  const annotations = [
    {
      annotation_level: "failure",
      message: "The job was not acquired by Runner of type hosted even after multiple attempts",
    },
  ];
  const state = {
    repository,
    sha,
    ci: { id: run.id },
    completed: {},
    workflows: {
      "cli-release": {
        id: run.id,
        dispatch_run_id: run.id,
        requested_at: new Date().toISOString(),
      },
    },
  };
  const writes = [];
  const current = { ...run };
  let saved;
  const options = {
    stage,
    run,
    state,
    beforeRetry: (target) => assert.equal(target, sha),
    save() {
      saved = structuredClone(state.runner_retries);
    },
    async gh([cmd, path, ...args]) {
      assert.equal(cmd, "api");
      if (args.length) {
        writes.push({ path, args, saved });
        return;
      }
      if (path === repo + "/actions/runs/12") return current;
      if (path === repo + "/actions/runs/12/attempts/" + run.run_attempt + "/jobs?per_page=100")
        return jobs;
      if (path === repo + "/check-runs/23/annotations?per_page=100") return annotations;
      assert.fail(path);
    },
  };
  return { options, run, current, state, job, jobs, annotations, writes };
}

test("retry only an unassigned job, record the request first and stop after two retries", async () => {
  const { options, run, current, job, writes } = fixture();
  for (const n of [1, 2, 3]) {
    run.run_attempt = current.run_attempt = job.run_attempt = n;
    if (n === 3) {
      await assert.rejects(retryUnassignedJob(options), (e) =>
        safeFailure(e).includes("limit reached"),
      );
      break;
    }
    await assert.rejects(retryUnassignedJob(options), Waiting);
    assert.equal(writes[n - 1].path, "repos/example/project/actions/jobs/23/rerun");
    assert.deepEqual(writes[n - 1].args, ["--method", "POST"]);
    assert.equal(writes[n - 1].saved.at(-1).attempt, n);
  }
  assert.equal(writes.length, 2);
});

test("only a CLI package from the original dispatch may be retried", async () => {
  for (const adopted of [false, true]) {
    const { options, job, jobs, state, writes } = fixture("cli");
    jobs.jobs.push({ ...job, id: 24, name: "publish", conclusion: "skipped" });
    jobs.total_count++;
    if (adopted) state.workflows["cli-release"] = { id: job.run_id };
    const invoke = () =>
      workflow({
        ...options,
        name: "cli-release",
        sha: state.sha,
        repository: state.repository,
        retryRunner: (run) => retryUnassignedJob({ ...options, run }),
      });
    await assert.rejects(invoke(), adopted ? /Workflow failed/ : Waiting);
    assert.equal(writes.length, adopted ? 0 : 1);
  }
});

test("a recovered CLI dispatch must retain its correlation marker before a rerun", async () => {
  const { options, state, run, current, writes } = fixture("cli");
  const record = state.workflows["cli-release"];
  delete record.dispatch_run_id;
  run.display_title = record.request_title = "CLI v1.2.3 · publish · example-request";
  current.display_title = "CLI v1.2.3 · build · different-request";
  await assert.rejects(retryUnassignedJob(options), /identity changed/);
  assert.deepEqual(writes, []);
  current.display_title = run.display_title;
  await assert.rejects(retryUnassignedJob(options), Waiting);
  assert.equal(writes.length, 1);
});

test("real failures, cancellations, incomplete evidence and foreign runs never trigger retries", async () => {
  for (const change of [
    (f) => f.job.steps.push({ conclusion: "failure" }),
    (f) => delete f.job.steps,
    (f) => (f.job.runner_id = 1),
    (f) => (f.job.labels = ["self-hosted"]),
    (f) => (f.job.name = "publish"),
    (f) => (f.job.check_run_url += "1"),
    (f) => f.job.run_attempt++,
    (f) => f.job.run_id++,
    (f) => f.jobs.total_count++,
    (f) => {
      f.jobs.jobs.push({ ...f.job, id: 25, conclusion: "failure" });
      f.jobs.total_count++;
    },
    (f) => (f.annotations[0].annotation_level = "notice"),
    (f) => (f.annotations[0].message = "The operation was canceled."),
    (f) => f.annotations.push({ annotation_level: "failure", message: "Tests failed." }),
    (f) => (f.run.conclusion = "cancelled"),
    (f) => (f.run.repository.full_name = "another/project"),
    (f) => delete f.state.workflows["cli-release"].dispatch_run_id,
    (f) => f.state.workflows["cli-release"].dispatch_run_id++,
    (f) => f.run.id++,
    (f) => (f.state.completed.cli = {}),
    (f) => (f.options.stage = "pages"),
  ]) {
    const f = fixture("cli");
    change(f);
    await retryUnassignedJob(f.options);
    assert.equal(f.state.runner_retries, undefined, String(change));
    assert.deepEqual(f.writes, [], String(change));
  }
});

test("a changed target or concurrent attempt stops the request before any write", async () => {
  const { options, current, writes, state } = fixture();
  current.head_branch = "other";
  await assert.rejects(retryUnassignedJob(options), /identity/);
  current.head_branch = "main";
  current.run_attempt++;
  await assert.rejects(retryUnassignedJob(options), Waiting);
  options.beforeRetry = () => {
    throw Error("Remote main moved");
  };
  await assert.rejects(retryUnassignedJob(options), /Remote main moved/);
  assert.deepEqual(writes, []);
  assert.equal(state.runner_retries, undefined);
});

test("stale retry intent eventually stops for inspection without sending again", async () => {
  const { options, state, writes } = fixture();
  await assert.rejects(retryUnassignedJob(options), Waiting);
  state.runner_retries[0].requested_at = new Date(0).toISOString();
  await assert.rejects(retryUnassignedJob(options), (e) => safeFailure(e).includes("unconfirmed"));
  assert.equal(writes.length, 1);
});
