import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  renameSync,
  lstatSync,
  linkSync,
  realpathSync,
  existsSync,
  openSync,
  fsyncSync,
  closeSync,
  unlinkSync,
} from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { validateTag } from "../prepare-image-release.mjs";
export const stages = [
  "checks",
  "push",
  "ci",
  "release",
  "cli",
  "images",
  "pages",
  "server",
  "report",
];
export class Waiting extends Error {
  static forRun(stage, run) {
    const error = new Waiting(`${stage}: run ${run.id} ${run.status}`);
    if (run.status === "queued") error.reason = "REMOTE_QUEUED";
    if (run.status === "in_progress") error.reason = "REMOTE_RUNNING";
    return error;
  }
}
export function selectStages(flags) {
  const selected = stages.filter((s) => flags.has("--" + s));
  if (
    selected.some((s) =>
      ["release", "cli", "images", "pages", "server", "report"].includes(s),
    ) &&
    !selected.includes("ci")
  )
    selected.push("ci");
  return stages.filter((s) => selected.includes(s));
}
export function privatePath(
  root,
  value,
  { directory = false, missing = false } = {},
) {
  const base = path.join(realpathSync(root), ".local", "release");
  const target = path.resolve(root, value);
  if (!target.startsWith(base + path.sep) && target !== base)
    throw Error("Private release files must stay under .local/release.");
  let current = root;
  for (const part of path.relative(root, target).split(path.sep)) {
    current = path.join(current, part);
    const stat = lstatSync(current, { throwIfNoEntry: false });
    if (!stat) {
      if (missing) continue;
      throw Error("Private release file is missing.");
    }
    if (stat.isSymbolicLink())
      throw Error("Private release paths must not contain symlinks.");
  }
  if (existsSync(target)) {
    const stat = lstatSync(target);
    if (directory ? !stat.isDirectory() : !stat.isFile())
      throw Error("Unexpected private file type.");
    if ((stat.mode & 0o077) !== 0)
      throw Error("Private release files need mode 600; directories need 700.");
  }
  return target;
}
export function writePrivate(root, file, data) {
  privatePath(root, file, { missing: true });
  const parent = path.dirname(file);
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  privatePath(root, parent, { directory: true });
  // Older workers used one fixed scratch path. Leave any interrupted legacy
  // write for inspection. A new interrupted write cannot block the next one.
  if (existsSync(privatePath(root, file + ".tmp", { missing: true })))
    throw Object.assign(Error("Pending legacy checkpoint write."), {
      code: "EEXIST",
    });
  const tmp = privatePath(root, file + "." + randomUUID() + ".tmp", {
    missing: true,
  });
  const fd = openSync(tmp, "wx", 0o600);
  try {
    try {
      writeFileSync(fd, JSON.stringify(data, null, 2) + "\n");
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, file);
  } catch (error) {
    unlinkSync(tmp);
    throw error;
  }
}
export function acquireLock(root, file) {
  privatePath(root, file, { missing: true });
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  // Publish the PID and the lock in a single exclusive step. A killed writer
  // can leave an unused scratch file, but never a lock with an empty owner.
  const tmp = file + "." + randomUUID() + ".tmp";
  const fd = openSync(tmp, "wx", 0o600);
  try {
    try {
      writeFileSync(fd, String(process.pid));
    } finally {
      closeSync(fd);
    }
    linkSync(tmp, file);
  } finally {
    unlinkSync(tmp);
  }
  return () => {
    if (readFileSync(file, "utf8") !== String(process.pid))
      throw Error("Lock belongs to another worker.");
    unlinkSync(file);
  };
}
export function command(
  bin,
  args,
  { input, cwd, timeout = 60000, allowNoMatch = false, classifyFailure } = {},
) {
  try {
    return execFileSync(bin, args, {
      cwd,
      input,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"],
      timeout,
      maxBuffer: 16 * 1024 * 1024,
    });
  } catch (error) {
    if (allowNoMatch && error.status === 1) return "";
    if (classifyFailure) throw classifyFailure(error);
    throw Error(
      `${path.basename(bin)} failed; check authentication, permissions or the named stage. Command output is suppressed to protect private data.`,
    );
  }
}
export function validateConfig(root, config) {
  if (
    config.schema_version !== 1 ||
    !/^[\w.-]+\/[\w.-]+$/.test(config.repository ?? "")
  )
    throw Error("Invalid private release configuration.");
  if (config.branch !== "main")
    throw Error("Only main release workflows are supported.");
  for (const name of ["server", "report"]) {
    const hook = config.hooks?.[name];
    if (!hook) continue;
    if (
      !Array.isArray(hook) ||
      hook.length !== 2 ||
      !["python3", "node"].includes(hook[0])
    )
      throw Error("Hook must be [python3|node, private-script-path].");
    privatePath(root, hook[1]);
  }
  if (
    config.report_requires &&
    (!Array.isArray(config.report_requires) ||
      config.report_requires.some((x) => !["server", "pages"].includes(x)))
  )
    throw Error("Invalid report prerequisites.");
  return config;
}
export function assertRunIdentity(
  run,
  sha,
  { event = "workflow_dispatch", workflow } = {},
) {
  if (
    run.head_sha !== sha ||
    run.head_branch !== "main" ||
    run.event !== event ||
    run.path !== ".github/workflows/" + workflow
  )
    throw Error("Workflow identity does not match the pinned source.");
}
export function assertRun(run, sha, options) {
  assertRunIdentity(run, sha, options);
  if (run.status === "completed" && run.conclusion !== "success")
    throw Error("Workflow failed; inspect Actions before retrying.");
  return run;
}

// A pending release may predate the optional correlation input. Check the
// pinned workflow rather than the operator's (possibly modified) checkout.
function dispatchMarker(root, sha, name, inputs) {
  if (!root) return;
  const file = ".github/workflows/" + name + ".yml";
  if (
    !command("git", ["ls-tree", "--name-only", sha, "--", file], {
      cwd: root,
    }).trim()
  )
    return;
  const yaml = command("git", ["show", sha + ":" + file], { cwd: root });
  if (
    !/^      release_request:$/m.test(yaml) ||
    !/^run-name: .*inputs\.release_request/m.test(yaml)
  )
    return;
  const title = {
    "cli-release": `CLI ${inputs.tag} · ${inputs.publish === "true" ? "publish" : "build"}`,
    images: "Images " + inputs.tag,
    pages: "Pages",
  }[name];
  const id = randomUUID();
  return title && { id, title: title + " · " + id };
}

// A dispatch timestamp, a coincident commit or adoption of a pending run
// permits no retry. Require the API receipt or the exact one-time title.
export function ownsDispatch(record, run) {
  if (
    !record?.requested_at ||
    !Number.isSafeInteger(record.id) ||
    record.id !== run.id
  )
    return false;
  if (record.dispatch_run_id !== undefined)
    return record.dispatch_run_id === run.id;
  return !!record.request_title && record.request_title === run.display_title;
}

// Intent is persisted BEFORE dispatch. An uncertain response never causes an automatic redispatch.
export async function workflow({
  root,
  name,
  sha,
  repository,
  state,
  save,
  gh,
  now = () => new Date().toISOString(),
  inputs = {},
  adopt,
  beforeDispatch,
  retryRunner,
}) {
  const workflowName = name + ".yml";
  const api = `repos/${repository}/actions/workflows/${workflowName}/runs?event=workflow_dispatch&branch=main&head_sha=${sha}&per_page=100`;
  let record = state.workflows[name];
  if (!record) {
    const list = await gh(["api", api]);
    const existing = await adopt?.(list.workflow_runs);
    if (existing) {
      assertRun(existing, sha, { workflow: workflowName });
      state.workflows[name] = { id: existing.id };
      save();
      throw new Waiting(name + ": existing workflow identified.");
    }
    // Check after the list query and any retries, immediately before recording intent.
    await beforeDispatch?.();
    const marker = dispatchMarker(root, sha, name, inputs);
    record = {
      after_id: Math.max(0, ...list.workflow_runs.map((r) => r.id)),
      requested_at: now(),
      ...(marker && { request_title: marker.title }),
    };
    state.workflows[name] = record;
    save();
    let receipt;
    try {
      receipt = await gh([
        "api",
        `repos/${repository}/actions/workflows/${workflowName}/dispatches`,
        "--method",
        "POST",
        "-H",
        "X-GitHub-Api-Version: 2026-03-10",
        "-f",
        "ref=main",
        ...Object.entries(inputs).flatMap(([k, v]) => [
          "-f",
          `inputs[${k}]=${v}`,
        ]),
        ...(marker ? ["-f", "inputs[release_request]=" + marker.id] : []),
      ]);
    } catch {
      throw new Waiting(
        `${name}: dispatch outcome uncertain. Resume to discover the run; it will not be dispatched again.`,
      );
    }
    if (
      !Number.isSafeInteger(receipt?.workflow_run_id) ||
      receipt.workflow_run_id <= record.after_id
    )
      throw new Waiting(
        name + ": dispatch response lacks a new run ID. Check Actions.",
      );
    record.id = record.dispatch_run_id = receipt.workflow_run_id;
    save();
  }
  if (!record.id) {
    const list = await gh(["api", api]);
    const candidates = list.workflow_runs.filter(
      (r) =>
        Number.isSafeInteger(r.id) &&
        r.id > record.after_id &&
        r.head_sha === sha &&
        (!record.request_title || r.display_title === record.request_title),
    );
    if (candidates.length > 1)
      throw Error(
        `${name}: multiple matching runs. Reconcile the private checkpoint with Actions before resuming.`,
      );
    if (!candidates.length)
      throw new Waiting(
        `${name}: waiting for the dispatched run. If it never appears, inspect Actions before clearing this intent.`,
      );
    if (!record.request_title)
      throw Error(
        "Workflow dispatch unconfirmed. Inspect the original Actions run before resuming.",
      );
    assertRunIdentity(candidates[0], sha, { workflow: workflowName });
    record.id = candidates[0].id;
    save();
  }
  if (!Number.isSafeInteger(record.id) || record.id <= 0)
    throw Error("Invalid workflow run ID.");
  const run = await gh([
    "api",
    `repos/${repository}/actions/runs/${record.id}`,
  ]);
  if (
    run.id !== record.id ||
    (run.repository &&
      run.repository.full_name?.toLowerCase() !== repository.toLowerCase()) ||
    ((record.request_title || record.dispatch_run_id) &&
      !ownsDispatch(record, run))
  )
    throw Error("Workflow run identity changed.");
  assertRunIdentity(run, sha, { workflow: workflowName });
  // Only our own dispatch can authorize retrying a package job and its dependents.
  if (
    ownsDispatch(record, run) &&
    run.status === "completed" &&
    run.conclusion === "failure"
  )
    await retryRunner?.(run);
  assertRun(run, sha, { workflow: workflowName });
  if (run.status !== "completed")
    throw Waiting.forRun(name, run);
  return run;
}
export function sourceVersion(version) {
  validateTag("v" + version);
  return version;
}
export function requireHookProof(result, context) {
  if (
    result?.verified !== true ||
    result.sha !== context.sha ||
    result.version !== context.version
  )
    throw Error(
      "Private hook did not return verified evidence for the pinned source.",
    );
  return result;
}

export function parseJSON(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw Error("Invalid JSON response; raw output withheld.");
  }
}
