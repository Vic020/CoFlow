import test from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { writePrivate, Waiting } from "./release/core.mjs";
import {
  beginPipeline,
  readPipeline,
  reconcileLocks,
  summary,
  profileStages,
} from "./release/pipeline.mjs";
import { brief, deliveryFailure, issueFor } from "./release/progress.mjs";

function setup(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "coflow-recovery-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const base = join(root, ".local/release");
  const directory = join(base, "runs", "test");
  const sha = "1".repeat(40),
    version = "1.2.3",
    pid = 2147483647;
  const latest = join(base, "latest.json");
  const lock = join(base, "pipeline.lock");
  const file = join(directory, "pipeline.json");
  const plan = {
    sha,
    version,
    profile: "standard",
    pid,
    config_hash: "hash",
    done: [],
    stages: profileStages,
  };
  return { root, directory, latest, lock, file, plan };
}

test("an interrupted first launch can only reconstruct a blank preflight, without writing on status", (t) => {
  const { root, directory, latest, lock, file, plan } = setup(t);
  const { sha, version, pid, profile, config_hash } = plan;
  writePrivate(root, latest, {
    sha,
    version,
    pid,
    status: "running",
    bootstrap: { profile, config_hash },
  });
  writeFileSync(lock, String(pid), { mode: 0o600 });
  const before = readFileSync(latest);
  const previous = readPipeline(root, directory, sha);
  assert.equal(previous.status, "interrupted");
  assert.equal(previous.initializing, true);
  assert.deepEqual(previous.done, []);
  assert.deepEqual(readFileSync(latest), before);
  assert(!existsSync(file));
  assert.equal(summary(previous).reason, "INTERRUPTED");
  reconcileLocks(root, directory, previous);
  assert.throws(
    () =>
      beginPipeline({
        root,
        directory,
        sha,
        version,
        profile,
        hash: "wrong",
        resume: true,
        previous,
      }),
    /changed configuration/,
  );
  const job = beginPipeline({
    root,
    directory,
    sha,
    version,
    profile,
    hash: config_hash,
    resume: true,
    previous,
  });
  job.ready(1);
  const started = readPipeline(root, directory, sha);
  assert.equal(started.initializing, false);
  assert.equal(started.delivery.rollover_spaces, 1);
  assert.equal(JSON.parse(readFileSync(latest)).bootstrap, undefined);
  // Simulate a crash without publishing a terminal result. All files live in the disposable fixture.
  writePrivate(root, latest, { sha, version, pid, status: "running" });
  rmSync(file);
  assert.throws(
    () => readPipeline(root, directory, sha),
    /Missing original pipeline/,
  );
});

test("resuming after a crash before the worker saved its PID requires the precise predecessor", (t) => {
  const { root, directory, latest, lock, file, plan } = setup(t);
  const { sha, version, pid } = plan;
  const updated_at = "2026-02-28T10:00:00.000Z";
  writePrivate(root, file, {
    ...plan,
    status: "waiting",
    stage: "ci",
    updated_at,
  });
  const claim = { sha, version, pid: pid - 1, status: "running" };
  writePrivate(root, latest, { ...claim, resuming: "unrelated" });
  writeFileSync(lock, String(claim.pid), { mode: 0o600 });
  assert.throws(
    () => reconcileLocks(root, directory, readPipeline(root, directory, sha)),
    /another worker/,
  );
  writePrivate(root, latest, { ...claim, resuming: updated_at });
  const previous = readPipeline(root, directory, sha);
  assert.equal(previous.status, "interrupted");
  assert.equal(previous.pid, claim.pid);
  reconcileLocks(root, directory, previous);
  assert(!existsSync(lock));
});

test("a live parallel failure is visible while another stage waits, with separate timers and safe reasons", (t) => {
  const { plan } = setup(t);
  const job = {
    ...plan,
    status: "running",
    needs_ai: false,
    stage: "server",
    active: { pages: Date.now() - 5000 },
    issues: {
      pages: issueFor(new Waiting("pending")),
      server: issueFor(
        Object.assign(Error("sensitive"), { reason: "SERVER_UNCONFIRMED" }),
      ),
    },
    elapsed_ms: { server: 2300 },
    local_sync: false,
    docs_sha: "2".repeat(40),
  };
  const info = summary(job);
  assert.equal(info.needs_ai, true);
  assert.equal(info.reason, "SERVER_UNCONFIRMED");
  assert.equal(info.elapsed_seconds.server, 2);
  assert(info.elapsed_seconds.pages >= 5);
  assert.deepEqual(info.active, ["pages"]);
  assert.match(brief(job, info), /本地未快进/);
  assert.doesNotMatch(JSON.stringify(info), /sensitive/);
  for (const reason of [
    "secret",
    "__proto__",
    "constructor",
    ["SECRET"],
    null,
  ]) {
    const error = deliveryFailure({ reason, reports: 3, rollover_spaces: -1 });
    assert.equal(error.reports, undefined);
    assert.equal(error.rollover_spaces, undefined);
    assert.equal(issueFor(error).reason, "STAGE_FAILED");
  }
  assert.equal(
    issueFor(deliveryFailure({ reason: "BINDING_READBACK" })).reason,
    "READBACK",
  );
  assert.equal(
    issueFor(deliveryFailure({ reason: "REPORT_DATE" })).reason,
    "REPORT_DATE",
  );
});

test("GitHub query failures expose only allowlisted reasons and guidance in status and brief", (t) => {
  const { plan } = setup(t);
  for (const reason of [
    "GH_NETWORK",
    "GH_TIMEOUT",
    "GH_SERVER",
    "GH_RATE_LIMIT",
    "GH_AUTH",
    "GH_FORBIDDEN",
    "GH_NOT_FOUND",
    "GH_INVALID_RESPONSE",
    "GH_UNAVAILABLE",
    "GH_QUERY_FAILED",
  ]) {
    const error = Object.assign(Error("sensitive"), {
      reason,
      stderr: "sensitive",
    });
    const job = {
      ...plan,
      status: "failed",
      stage: "ci",
      runs: { ci: 123 },
      issues: { ci: issueFor(error) },
    };
    const info = summary(job);
    const output = brief(job, info);
    assert.equal(info.reason, reason);
    assert.match(info.next_step, /\p{Script=Han}/u);
    assert.ok(output.includes(info.next_step));
    assert.ok(output.includes(reason + " #123"));
    assert.doesNotMatch(JSON.stringify(info) + output, /sensitive/);
    assert.equal(issueFor(deliveryFailure({ reason })).reason, "STAGE_FAILED");
  }
  for (const reason of ["GH_TIMEOUT: private", "__proto__", ["GH_TIMEOUT"]]) {
    const error = Object.assign(Error("GH_TIMEOUT"), { reason });
    assert.equal(issueFor(error).reason, "STAGE_FAILED");
  }
});

test("query retries and runner reruns remain distinct during recovery and after success", (t) => {
  const { plan } = setup(t);
  const job = {
    ...plan,
    status: "running",
    stage: "ci",
    github_retries: { ci: 2 },
    runner_retries: { ci: 1 },
    issues: { ci: issueFor(Object.assign(new Waiting(), { reason: "GH_TIMEOUT" })) },
  };
  const info = summary(job);
  assert.equal(info.recovery, "automatic");
  assert.match(info.next_step, /重试 GitHub 查询/);
  assert.match(brief(job, info), /查询重试 2 次，作业重跑 1 次/);
  job.issues = {};
  job.done = ["ci"];
  assert.equal(summary(job).reason, undefined);
  assert.match(brief(job, summary(job)), /查询重试 2 次，作业重跑 1 次/);
});

test("compact progress distinguishes a queued job from a running job without any extra queries", (t) => {
  const { plan } = setup(t);
  const job = {
    ...plan,
    needs_ai: true,
    status: "waiting",
    stage: "cli",
    runs: { "cli-release": 431 },
    issues: {
      cli: issueFor(Waiting.forRun("cli", { id: 431, status: "queued" })),
    },
  };
  assert.equal(summary(job).reason, "REMOTE_QUEUED");
  assert.match(brief(job, summary(job)), /排队中 #431/);
  job.issues.cli = issueFor(
    Waiting.forRun("cli", { id: 431, status: "in_progress" }),
  );
  assert.match(brief(job, summary(job)), /执行中 #431/);
});

test("conditional delivery failures preserve the first receipt and distinguish conflicts from unavailable services", (t) => {
  const { plan } = setup(t);
  for (const reason of [
    "HTTP_409",
    "REPORT_TIMESTAMP",
    "HTTP_404",
    "HTTP_405",
  ]) {
    const failed = deliveryFailure({ reason, reports: 1 });
    const info = summary({
      ...plan,
      status: "failed",
      stage: "report",
      issues: { report: issueFor(failed) },
      delivery: { reports: failed.reports },
    });
    assert.equal(info.reason, reason);
    assert.equal(info.delivery.reports, 1);
    assert.equal(
      info.recovery,
      reason === "HTTP_409" ? "human_review" : "agent_review",
    );
    assert.ok(info.next_step);
  }
});
