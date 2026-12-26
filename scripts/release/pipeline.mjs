import { fork, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, unlinkSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import {
  acquireLock,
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

export function readPipeline(root, directory, sha) {
  const job = read(root, path.join(directory, "pipeline.json"));
  if (!job) return null;
  if (
    job.sha !== sha ||
    !["standard", "full"].includes(job.profile) ||
    !Array.isArray(job.done) ||
    job.stages?.join() !== profileStages.join()
  )
    throw Error("Invalid release plan. Inspect the private checkpoint.");
  if (job.status === "running" && !alive(job.pid)) {
    job.status = "interrupted";
    job.needs_ai = true;
    job.error =
      "Worker stopped. Check the lock, remote runs and receipts before resuming.";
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
    needs_ai,
    error,
    updated_at,
    runs,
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
  const result = job.status === "completed" ? "完成" : "需要检查";
  const message = "CoFlow v" + job.version + " · " + result + " · " + job.stage;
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
  if (previous?.status !== "interrupted" || alive(previous.pid))
    throw Error("Only an interrupted worker can be reconciled.");
  const release = path.join(root, ".local/release");
  const releaseLock = acquireLock(root, path.join(release, "reconcile.lock"));
  try {
    const files = [
      path.join(directory, "runner.lock"),
      path.join(release, "pipeline.lock"),
    ];
    for (const file of files) {
      privatePath(root, file, { missing: true });
      if (
        existsSync(file) &&
        readFileSync(file, "utf8") !== String(previous.pid)
      )
        throw Error("Lock belongs to another worker.");
    }
    for (const file of files) if (existsSync(file)) unlinkSync(file);
  } finally {
    releaseLock();
  }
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
    writePrivate(root, path.join(root, latest), { sha, status: "running" });
    save();
  } catch (error) {
    lock();
    throw error;
  }
  return {
    ready() {
      if (process.connected) {
        process.send({ state: summary(job) });
        process.disconnect();
      }
    },
    update(stage, state, done = false) {
      const runs = {};
      for (const [key, r] of Object.entries({
        ...state.workflows,
        ci: state.completed.ci ?? state.ci,
        docs_ci: state.completed.docs_ci ?? state.docs_ci,
      }))
        if (Number.isSafeInteger(r?.id)) runs[key] = r.id;
      const add = done && !job.done.includes(stage);
      const unchanged =
        job.stage === stage &&
        !add &&
        JSON.stringify(runs) === JSON.stringify(job.runs);
      if (unchanged && Date.now() - Date.parse(job.updated_at) < 60000) return;
      job.stage = stage;
      job.runs = runs;
      if (add) job.done.push(stage);
      job.docs_sha = state.completed.docs?.sha;
      job.local_sync = state.completed.docs?.local_sync;
      save();
    },
    finish(error, stage) {
      try {
        if (stage) job.stage = stage;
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
  if (error instanceof Waiting)
    return "Remote work pending. Resume the pinned run after checking Actions.";
  if (error?.code === "EEXIST")
    return "Release lock or pending write exists. Verify the process and remote state.";
  if (error?.message?.includes("Workflow failed"))
    return "Workflow failed. Inspect the recorded Actions run.";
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
