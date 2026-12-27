import { fork, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, unlinkSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { GitHubReadError } from "./github.mjs";
import { headline, issueFor, progressInfo } from "./progress.mjs";
import {
  acquireLock,
  assertRunIdentity,
  parseJSON,
  privatePath,
  writePrivate,
  Waiting,
} from "./core.mjs";

export const profileStages = [
  "checks",
  "push",
  "ci",
  "release",
  "cli",
  "images",
  "pages",
  "server",
  "verify",
  "docs",
  "docs_ci",
  "report",
];
const timestamp = () => new Date().toISOString();
const latest = ".local/release/latest.json";
const read = (root, file) => {
  const target = privatePath(root, file, { missing: true });
  return existsSync(target) ? parseJSON(readFileSync(target, "utf8")) : null;
};

export function latestSource(root) {
  const value = read(root, latest);
  if (!value) return null;
  if (!/^[a-f0-9]{40}$/.test(value.sha))
    throw Error("Invalid release pointer.");
  return value.sha;
}

function alive(pid) {
  if (!Number.isSafeInteger(pid) || pid < 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code !== "ESRCH";
  }
}

// The state file is committed first. An interruption may leave it one stage
// ahead of the display checkpoint. Check both before skipping any work.
export function checkReceipts(job, state) {
  const { sha, version, done } = job;
  const completed = state?.completed;
  if (
    !completed ||
    state.sha !== sha ||
    state.version !== version ||
    done.some((stage) => !completed[stage])
  )
    throw Error("Missing original stage receipt.");
  for (const [stage, receipt] of Object.entries(completed)) {
    const invalid = () => {
      throw Error("Missing original or invalid stage receipt.");
    };
    if (
      !profileStages.includes(stage) ||
      !Number.isFinite(Date.parse(receipt?.verified_at))
    )
      invalid();
    if (["ci", "images", "pages", "docs_ci"].includes(stage)) {
      const ci = stage === "ci" || stage === "docs_ci";
      const source = stage === "docs_ci" ? completed.docs?.sha : sha;
      const id = ci ? state[stage]?.id : state.workflows?.[stage]?.id;
      if (
        !source ||
        receipt.status !== "completed" ||
        receipt.conclusion !== "success" ||
        !Number.isSafeInteger(receipt.id) ||
        receipt.id < 1 ||
        (id !== undefined && id !== receipt.id)
      )
        invalid();
      assertRunIdentity(receipt, source, {
        event: ci ? "push" : "workflow_dispatch",
        workflow: (ci ? "ci" : stage) + ".yml",
      });
    } else if (stage === "release") {
      if (
        receipt.tag_name !== "v" + version ||
        receipt.draft ||
        receipt.prerelease
      )
        invalid();
    } else if (receipt.verified !== true) invalid();
    if (
      stage === "cli" &&
      (receipt.head_sha !== sha ||
        !Array.isArray(receipt.assets) ||
        receipt.assets.length !== 4)
    )
      invalid();
    if (
      ["server", "report", "verify"].includes(stage) &&
      (receipt.sha !== sha || receipt.version !== version)
    )
      invalid();
    if (
      stage === "server" &&
      (receipt.health_verified !== true ||
        receipt.backup_decode_verified !== true)
    )
      invalid();
    if (
      stage === "verify" &&
      (!(receipt.http_checks > 0) ||
        (job.profile === "full" && !(receipt.browser_checks > 0)))
    )
      invalid();
    if (
      stage === "docs" &&
      (receipt.source !== sha ||
        !/^[a-f0-9]{40}$/.test(receipt.sha) ||
        state.docs_intent !== receipt.sha)
    )
      invalid();
    if (
      stage === "report" &&
      (receipt.spaces !== 2 || receipt.reports !== 2 || receipt.needs_ai)
    )
      invalid();
  }
  const prerequisites = {
    push: ["checks"],
    ci: ["push"],
    release: ["ci"],
    cli: ["release"],
    images: ["release"],
    pages: ["release"],
    server: ["images", "cli"],
    verify: ["server", "pages"],
    docs: ["verify"],
    docs_ci: ["docs"],
    report: ["docs_ci"],
  };
  for (const [stage, required] of Object.entries(prerequisites))
    if (completed[stage] && required.some((key) => !completed[key]))
      throw Error("Missing original prerequisite receipt.");
  if (
    job.status === "completed" &&
    !profileStages.every((stage) => done.includes(stage))
  )
    throw Error("Missing original completion evidence.");
}

export function readPipeline(root, directory, sha) {
  let job = read(root, path.join(directory, "pipeline.json"));
  const pointer = read(root, latest);
  // The launch pointer is written under the global lock before any external action.
  // It carries only enough data to reconstruct an empty, reviewed preflight.
  if (!job) {
    if (pointer?.sha === sha && pointer.bootstrap) {
      job = {
        ...pointer.bootstrap,
        sha,
        version: pointer.version,
        pid: pointer.pid,
        stages: profileStages,
        done: [],
        status: "running",
        stage: "preflight",
        initializing: true,
      };
    } else if (pointer?.sha === sha)
      throw Error("Missing original pipeline. Inspect local receipts.");
  }
  if (!job) return null;
  if (
    job.sha !== sha ||
    !["standard", "full"].includes(job.profile) ||
    !Array.isArray(job.done) ||
    new Set(job.done).size !== job.done.length ||
    job.done.some((s) => !profileStages.includes(s)) ||
    job.stages?.join() !== profileStages.join()
  )
    throw Error("Invalid release plan. Inspect the private checkpoint.");
  // A resumed worker may have died after claiming latest but before replacing
  // its predecessor's pipeline. Only the exact previous snapshot can be adopted.
  if (
    pointer?.sha === sha &&
    pointer.status === "running" &&
    pointer.resuming &&
    pointer.resuming === job.updated_at &&
    job.pid !== pointer.pid &&
    pointer.version === job.version &&
    ["failed", "waiting", "running"].includes(job.status)
  ) {
    job.pid = pointer.pid;
    job.status = "running";
    job.stage = "preflight";
  }
  if (job.status === "running" && !alive(job.pid)) {
    job.status = "interrupted";
    job.needs_ai = true;
    job.error =
      "Worker stopped. Check the lock, remote runs and receipts before resuming.";
  }
  if (job.status === "completed") {
    const state = read(root, path.join(directory, "state.json"));
    checkReceipts(job, state);
    job.delivery ??= { reports: state.completed.report.reports };
    const ownLock = (file) => {
      const lock = privatePath(root, file, { missing: true });
      try {
        return readFileSync(lock, "utf8") === String(job.pid);
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        return false;
      }
    };
    if (
      pointer?.sha === sha &&
      !alive(job.pid) &&
      (pointer.status !== "completed" ||
        ownLock(".local/release/pipeline.lock") ||
        ownLock(path.join(directory, "runner.lock")))
    ) {
      job.repair_pending = true;
      job.needs_ai = true;
    }
  }
  return job;
}

export function summary(job) {
  const {
    version,
    sha,
    profile,
    status,
    stage,
    needs_ai,
    error,
    updated_at,
    runs,
    runner_retries,
    github_retries,
    docs_sha,
    local_sync,
  } = job;
  return {
    version,
    sha,
    profile,
    status,
    stage,
    progress: job.done.length + "/" + job.stages.length,
    needs_ai:
      needs_ai ||
      Object.values(job.issues ?? {}).some(
        (issue) => issue.status === "failed",
      ),
    error,
    updated_at,
    runs,
    ...progressInfo(job),
    repair_pending: job.repair_pending,
    runner_retries,
    github_retries,
    docs_sha,
    local_sync,
    log:
      ".local/release/runs/v" +
      version +
      "-" +
      sha.slice(0, 12) +
      "/events.jsonl",
  };
}

// Fork once. Only acknowledge the launch after the worker owns the lock and saved its plan.
export async function launch(args) {
  const worker = fork(process.argv[1], [...args, "--wait"], {
    detached: true,
    stdio: ["ignore", "ignore", "ignore", "ipc"],
  });
  await new Promise((resolve, reject) => {
    worker.once("error", reject);
    worker.once("exit", () =>
      reject(
        Error(
          "Worker stopped before startup. Inspect local preflight and locks.",
        ),
      ),
    );
    worker.once("message", (message) => {
      if (message.error) reject(Error(message.error));
      else {
        console.log(JSON.stringify(message.state));
        worker.unref();
        resolve();
      }
    });
  });
}

export function profileConfig(root, config, fingerprint, directory) {
  const settings = read(root, ".local/release/pipeline.json");
  if (
    !settings ||
    !Array.isArray(settings.report_hook) ||
    !config.hooks?.server
  )
    throw Error(
      "Configure pipeline.json report_hook and the server adapter before starting a profile.",
    );
  const hash = createHash("sha256")
    .update(fingerprint)
    .update(JSON.stringify(settings));
  for (const hook of [
    config.hooks.server,
    settings.report_hook,
    ...(settings.server_hook ? [settings.server_hook] : []),
  ]) {
    if (
      !Array.isArray(hook) ||
      hook.length !== 2 ||
      !["node", "python3"].includes(hook[0]) ||
      typeof hook[1] !== "string"
    )
      throw Error("Invalid release hook.");
    hash.update(readFileSync(privatePath(root, hook[1])));
  }
  for (const file of ["delivery-plan.json", "delivery-review.json"]) {
    const target = privatePath(root, path.join(directory, file), {
      missing: true,
    });
    if (existsSync(target)) hash.update(file).update(readFileSync(target));
  }
  return {
    hash: hash.digest("hex"),
    config: {
      ...config,
      server_probe: settings.server_probe === true,
      playwright_path: settings.playwright_path,
      hooks: {
        server: settings.server_hook ?? config.hooks.server,
        report: settings.report_hook,
      },
      report_requires: ["server", "pages"],
    },
    notify: settings.notify !== false,
  };
}

// No workflow output, hostnames, team information or user-controlled shell commands.
function notify(job) {
  const message = headline(summary(job));
  const options = { stdio: "ignore", timeout: 5000 };
  if (process.platform === "darwin") {
    return (
      spawnSync(
        "/usr/bin/osascript",
        [
          "-e",
          "on run argv",
          "-e",
          'display notification (item 1 of argv) with title "CoFlow Release"',
          "-e",
          "end run",
          message,
        ],
        options,
      ).status === 0
    );
  }
  if (process.platform === "linux")
    return (
      spawnSync("notify-send", ["CoFlow Release", message], options).status ===
      0
    );
  return false;
}

export function reconcileLocks(root, directory, previous) {
  if (
    !["interrupted", "failed", "waiting", "completed"].includes(
      previous?.status,
    ) ||
    !Number.isSafeInteger(previous.pid) ||
    previous.pid < 1 ||
    alive(previous.pid)
  )
    throw Error("Only an interrupted worker can be reconciled.");
  const release = path.join(root, ".local/release");
  const releaseLock = acquireLock(root, path.join(release, "reconcile.lock"));
  try {
    const files = [
      path.join(directory, "runner.lock"),
      path.join(release, "pipeline.lock"),
    ];
    const stale = [];
    for (const file of files) {
      privatePath(root, file, { missing: true });
      if (!existsSync(file)) continue;
      if (readFileSync(file, "utf8") !== String(previous.pid))
        throw Error("Lock belongs to another worker.");
      stale.push(file);
    }
    // The reconciliation lock excludes other reclaimers. A normal launcher
    // cannot replace a dead owner's exclusive lock until we unlink it.
    for (const file of stale) unlinkSync(file);
  } finally {
    releaseLock();
  }
}

// A crash can occur after durable completion but before the latest pointer is
// updated. A resume can only repair local bookkeeping for that same source.
export function repairCompletion(root, directory, previous) {
  if (previous.status !== "completed" || !previous.repair_pending)
    throw Error("Cannot resume a different checkpoint.");
  reconcileLocks(root, directory, previous);
  const unlock = acquireLock(
    root,
    path.join(root, ".local/release/pipeline.lock"),
  );
  try {
    const current = readPipeline(root, directory, previous.sha);
    if (
      latestSource(root) !== previous.sha ||
      current.status !== "completed" ||
      current.updated_at !== previous.updated_at
    )
      throw Error("Checkpoint changed during recovery.");
    writePrivate(root, path.join(root, latest), {
      sha: current.sha,
      version: current.version,
      status: "completed",
    });
  } finally {
    unlock();
  }
  return readPipeline(root, directory, previous.sha);
}

export function beginPipeline({
  root,
  directory,
  sha,
  version,
  profile,
  previous,
  hash,
  resume,
  desktop,
  supersede,
}) {
  if (
    previous &&
    (!resume || previous.config_hash !== hash || previous.profile !== profile)
  )
    throw Error(
      "Existing release or changed configuration. Resume only the original reviewed plan.",
    );
  if (resume && !previous) throw Error("No release to resume.");
  if (previous && ["running", "completed"].includes(previous.status))
    throw Error("Release is running or complete. Read --status.");
  const lock = acquireLock(
    root,
    path.join(root, ".local/release/pipeline.lock"),
  );
  const file = path.join(directory, "pipeline.json");
  const job = {
    config_hash: hash,
    sha,
    version,
    profile,
    stages: profileStages,
    done: [],
    runs: {},
    ...previous,
    initializing: previous?.initializing ?? !previous,
    elapsed_ms: previous?.elapsed_ms ?? {},
    active: {},
    issues: {},
    status: "running",
    pid: process.pid,
    stage: "preflight",
    needs_ai: false,
    error: undefined,
  };
  const save = () => {
    job.updated_at = timestamp();
    writePrivate(root, file, job);
    const log = privatePath(root, path.join(directory, "events.jsonl"), {
      missing: true,
    });
    appendFileSync(log, JSON.stringify(summary(job)) + "\n", { mode: 0o600 });
  };
  try {
    const current = read(root, file);
    if (current?.updated_at !== previous?.updated_at)
      throw Error("Checkpoint changed during startup.");
    const pinned = latestSource(root);
    if (pinned && pinned !== sha) {
      const active = read(root, latest);
      if (resume) throw Error("Cannot resume an older release.");
      if (active.status !== "completed") {
        const old = readPipeline(
          root,
          path.join(
            root,
            ".local/release/runs",
            "v" + version + "-" + pinned.slice(0, 12),
          ),
          pinned,
        );
        if (
          supersede !== pinned ||
          old?.status !== "failed" ||
          old.profile !== profile ||
          !["checks", "push", "ci"].includes(old.stage) ||
          old.done.includes("release")
        )
          throw Error("Another release is unfinished. Inspect --status first.");
      }
    }
    writePrivate(root, path.join(root, latest), {
      sha,
      version,
      pid: process.pid,
      status: "running",
      ...(resume && { resuming: previous.updated_at }),
      ...(job.initializing
        ? { bootstrap: { profile, config_hash: hash } }
        : {}),
    });
    save();
  } catch (error) {
    lock();
    throw error;
  }
  function stopTimer(stage) {
    const since = job.active[stage];
    if (since === undefined) return;
    job.elapsed_ms[stage] =
      (job.elapsed_ms[stage] ?? 0) + Math.max(0, Date.now() - since);
    delete job.active[stage];
  }
  return {
    ready(rolloverSpaces) {
      if (rolloverSpaces)
        job.delivery = { ...job.delivery, rollover_spaces: rolloverSpaces };
      if (job.initializing || resume) {
        job.initializing = false;
        save();
        writePrivate(root, path.join(root, latest), {
          sha,
          version,
          pid: process.pid,
          status: "running",
        });
      }
      if (process.connected) {
        process.send({ state: summary(job) });
        process.disconnect();
      }
    },
    retryQuery(stage, reason) {
      job.github_retries ??= {};
      job.github_retries[stage] = (job.github_retries[stage] ?? 0) + 1;
      job.issues[stage] = issueFor(Object.assign(new Waiting(), { reason }));
      save();
    },
    update(stage, state, done = false, error) {
      const before = JSON.stringify([job.active, job.issues, job.delivery]);
      if (done || (error && !(error instanceof Waiting))) stopTimer(stage);
      else job.active[stage] ??= Date.now();
      if (error) job.issues[stage] = issueFor(error);
      else if (done) delete job.issues[stage];
      if (stage === "report" && (done || error)) {
        const source = done ? state.completed.report : error;
        job.delivery ??= {};
        for (const k of [
          "reports",
          "rollover_spaces",
          "plans_checked",
          "tasks_completed",
        ])
          if (Number.isSafeInteger(source?.[k]) && source[k] >= 0)
            job.delivery[k] = source[k];
      }
      const runs = {};
      for (const [key, r] of Object.entries({
        ...state.workflows,
        ci: state.completed.ci ?? state.ci,
        docs_ci: state.completed.docs_ci ?? state.docs_ci,
      }))
        if (Number.isSafeInteger(r?.id)) runs[key] = r.id;
      const retries = state.runner_retries?.length ? {} : undefined;
      for (const retry of state.runner_retries ?? [])
        retries[retry.stage] = (retries[retry.stage] ?? 0) + 1;
      const add = done && !job.done.includes(stage);
      const unchanged =
        before === JSON.stringify([job.active, job.issues, job.delivery]) &&
        !add &&
        JSON.stringify(retries) === JSON.stringify(job.runner_retries) &&
        JSON.stringify(runs) === JSON.stringify(job.runs);
      if (unchanged && Date.now() - Date.parse(job.updated_at) < 60000) return;
      job.stage =
        Object.keys(job.issues).find(
          (s) => job.issues[s].status === "failed",
        ) ??
        Object.keys(job.active).find((key) => !job.issues[key]) ??
        Object.keys(job.active)[0] ??
        stage;
      job.runs = runs;
      job.runner_retries = retries;
      if (add) job.done.push(stage);
      job.docs_sha = state.completed.docs?.sha;
      job.local_sync = state.completed.docs?.local_sync;
      save();
    },
    finish(error, stage) {
      try {
        if (stage) job.stage = stage;
        for (const key of Object.keys(job.active)) stopTimer(key);
        if (error && !job.issues[job.stage])
          job.issues[job.stage] = issueFor(error);
        job.status = error
          ? error instanceof Waiting
            ? "waiting"
            : "failed"
          : "completed";
        job.needs_ai = !!error;
        job.error = error ? safeFailure(error) : undefined;
        save();
        writePrivate(root, path.join(root, latest), {
          sha,
          version,
          status: job.status,
        });
        const accepted = desktop && notify(job);
        writePrivate(root, path.join(directory, "notification.json"), {
          ...summary(job),
          desktop_accepted: accepted,
        });
        console.log(JSON.stringify(summary(job)));
      } finally {
        lock();
      }
    },
  };
}

export function safeFailure(error) {
  if (error instanceof GitHubReadError) return error.message;
  if (error.reason === "SERVER_UNCONFIRMED")
    return "Server outcome unconfirmed. Inspect the deployment receipt before retrying.";
  if (
    error.message ===
    "Workflow dispatch unconfirmed. Inspect the original Actions run before resuming."
  )
    return error.message;
  if (error instanceof Waiting)
    return "Remote work pending. Resume the pinned run after checking Actions.";
  if (error?.code === "EEXIST")
    return "Release lock or pending write exists. Verify the process and remote state.";
  if (error?.message?.includes("Workflow failed"))
    return "Workflow failed. Inspect the recorded Actions run.";
  if (
    /^Runner retry (limit reached|is unconfirmed)\. Inspect the recorded Actions run\.$/.test(
      error?.message,
    )
  )
    return error.message;
  if (error?.message?.includes("failed; check authentication"))
    return error.message;
  if (
    /^(HTTP verification failed for|Anonymous browser verification failed at|Image (verification|labels|digest)|Full verification requires|Existing tag|Version already labels|Start on main|Configure pipeline|Missing original|Checkpoint configuration|Invalid team or Pages|Another release|Remote main moved|Only an interrupted|Lock belongs|Release is running|Cannot resume)/.test(
      error?.message,
    )
  )
    return error.message;
  if (error?.message?.startsWith("Delivery review"))
    return "Delivery review missing or changed. Inspect the private plan, delivery-error.json and receipts.";
  return "Stage could not be verified. Inspect its private evidence before resuming.";
}
