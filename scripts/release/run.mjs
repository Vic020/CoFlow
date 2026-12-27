#!/usr/bin/env node
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import {
  requireReleaseSource,
  validateBuildPaths,
} from "../prepare-image-release.mjs";
import { githubClient } from "./github.mjs";
import { retryUnassignedJob } from "./runner-retry.mjs";
import { brief, deliveryFailure } from "./progress.mjs";
import {
  stages,
  selectStages,
  privatePath,
  writePrivate,
  acquireLock,
  command,
  validateConfig,
  assertRunIdentity,
  assertRun,
  workflow,
  Waiting,
  sourceVersion,
  requireHookProof,
  parseJSON,
} from "./core.mjs";
import { verifyImages, verifyPages } from "./artifacts.mjs";
import { cliRelease } from "./cli.mjs";
import { verifySites, prepareVerification } from "./verify.mjs";
import { isolated, publishEvidence } from "./evidence.mjs";
import {
  profileStages,
  latestSource,
  readPipeline,
  summary,
  profileConfig,
  launch,
  beginPipeline,
  checkReceipts,
  safeFailure,
  reconcileLocks,
  repairCompletion,
} from "./pipeline.mjs";
const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const args = process.argv.slice(2),
  flags = new Set(),
  values = {};
const help = `CoFlow release runner (plan-only by default)
  npm run release -- --checks --push --release --images --pages --server --report
  Add --execute only after authorizing those actions. Profiles publish one evidence commit. No automatic version changes.
  --profile standard|full   pinned pipeline (background by default)
  --reviewed       confirm preflight, scope, public evidence template and delivery review
  --wait           keep the profile worker in the foreground
  --reconciled     recover an interrupted worker after verifying no remote write is in flight
  --retry-server   allow another deployment only after checking the original remote operation
  --supersede SHA  replace a failed pre-publication plan with a reviewed fix for that version
  --resume         continue the original profile only, requires --execute
  --cli            publish and verify CLI assets for a stable release
  --ci             wait for exact-source main push CI
  --status         read local checkpoint only
  --brief          show a short human-readable --status
  --config PATH    private config under .local/release (default: config.json)
  --source SHA     resume a pinned commit; defaults to HEAD
  --wait-seconds N wait budget (default 45); exit 2 means waiting, resume same command
  --help           show this help
Never pass a token, hostname or private connection settings as CLI arguments.`;
let unlock, job, failure, failedStage;
try {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (
      [
        "--config",
        "--source",
        "--wait-seconds",
        "--profile",
        "--supersede",
      ].includes(arg)
    ) {
      if (!args[i + 1] || args[i + 1].startsWith("--"))
        throw Error("Missing option value.");
      values[arg] = args[++i];
    } else if (
      [
        "--execute",
        "--wait",
        "--reviewed",
        "--resume",
        "--reconciled",
        "--retry-server",
        "--brief",
        "--status",
        "--help",
        ...stages.map((s) => "--" + s),
      ].includes(arg)
    )
      flags.add(arg);
    else throw Error("Unknown release option. Use --help.");
  }
  if (flags.has("--help")) {
    console.log(help);
    process.exit(0);
  }
  const resume = flags.has("--resume"),
    status = flags.has("--status");
  const requested = values["--profile"];
  if (requested && !["standard", "full"].includes(requested))
    throw Error("Choose standard or full.");
  if (
    (resume && (requested || flags.has("--reviewed"))) ||
    ((resume || requested) &&
      (selectStages(flags).length || values["--config"] || status)) ||
    (!resume &&
      !requested &&
      (flags.has("--wait") || flags.has("--reviewed"))) ||
    (flags.has("--reconciled") && !resume) ||
    (flags.has("--retry-server") && !resume) ||
    (flags.has("--brief") && !status) ||
    (values["--supersede"] &&
      (!requested || !/^[a-f0-9]{40}$/.test(values["--supersede"]))) ||
    (status && flags.has("--execute"))
  )
    throw Error(
      "Cannot mix release modes, change a reviewed plan, or execute --status.",
    );
  const git = (...a) => command("git", a, { cwd: root }).trim();
  const source =
    values["--source"] ??
    ((status || resume) && !values["--config"] ? latestSource(root) : null) ??
    "HEAD";
  if (resume && source === "HEAD") throw Error("No pinned pipeline to resume.");
  if (source !== "HEAD" && !/^[a-f0-9]{40}$/.test(source))
    throw Error("Source must be a complete commit SHA.");
  const sha = git("rev-parse", "--verify", source + "^{commit}");
  const version = sourceVersion(git("show", sha + ":VERSION"));
  const tag = "v" + version;
  const directory = path.join(
    root,
    ".local/release/runs",
    tag + "-" + sha.slice(0, 12),
  );
  const previous = readPipeline(root, directory, sha);
  if (status && previous) {
    const info = summary(previous);
    console.log(
      flags.has("--brief") ? brief(previous, info) : JSON.stringify(info),
    );
    process.exit(0);
  }
  if (
    status &&
    !existsSync(
      privatePath(root, path.join(directory, "state.json"), { missing: true }),
    )
  ) {
    console.log(JSON.stringify({ status: "idle", version, sha }));
    process.exit(0);
  }
  if (resume && !previous) throw Error("No pinned pipeline for this source.");
  if (resume && previous.version !== version)
    throw Error("Missing original release version.");
  const profile = resume ? previous.profile : requested;
  const full = profile === "full";
  const selected = profile ? profileStages : selectStages(flags);
  const seconds = Number(values["--wait-seconds"] ?? (profile ? 3600 : 45));
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 3600)
    throw Error("Wait budget must be between 1 and 3600 seconds.");
  const configPath = privatePath(
    root,
    values["--config"] ?? ".local/release/config.json",
  );
  const configText = readFileSync(configPath, "utf8");
  let config = validateConfig(root, parseJSON(configText));
  const stateFile = path.join(directory, "state.json");
  privatePath(root, stateFile, { missing: true });
  const fingerprint = createHash("sha256").update(configText).digest("hex");
  const priorState = existsSync(stateFile)
    ? readFileSync(stateFile, "utf8")
    : null;
  const state =
    priorState !== null
      ? parseJSON(priorState)
      : {
          schema_version: 1,
          sha,
          version,
          repository: config.repository,
          config_hash: fingerprint,
          completed: {},
          workflows: {},
        };
  if (
    state.version !== version ||
    state.repository !== config.repository ||
    state.schema_version !== 1 ||
    state.sha !== sha ||
    state.config_hash !== fingerprint
  )
    throw Error(
      "Checkpoint identity/configuration changed; reconcile locally before proceeding.",
    );
  if (flags.has("--status")) {
    console.log(
      JSON.stringify(
        {
          version,
          sha,
          completed: Object.keys(state.completed),
          workflows: state.workflows,
        },
        null,
        2,
      ),
    );
    process.exit(0);
  }
  if (!profile || !flags.has("--execute"))
    console.log(
      `${tag} ${sha.slice(0, 12)}: ${selected.join(" → ") || "no stages selected"}`,
    );
  if (!flags.has("--execute")) {
    console.log(
      "PLAN ONLY. No writes, network requests, release, deployment or report.",
    );
    process.exit(0);
  }
  if (!selected.length) throw Error("Choose explicit stages.");
  if (profile) {
    if (
      !resume &&
      (!flags.has("--reviewed") || !values["--source"] || source === "HEAD")
    )
      throw Error(
        "Start with the reviewed 40-character --source and --reviewed.",
      );
    if (!resume && (previous || priorState !== null))
      throw Error(
        "A release already exists. Inspect --status and resume its original scope.",
      );
    if (resume && ["completed", "running"].includes(previous.status)) {
      const current = previous.repair_pending
        ? repairCompletion(root, directory, previous)
        : previous;
      console.log(JSON.stringify(summary(current)));
      process.exit(0);
    }
    if (
      resume &&
      flags.has("--retry-server") &&
      (!state.server_intent || state.completed.server)
    )
      throw Error(
        "Cannot resume a deployment without an unconfirmed server operation.",
      );
    if (!flags.has("--wait")) {
      await launch(
        resume && !values["--source"] ? [...args, "--source", sha] : args,
      );
      process.exit(0);
    }
  } else if (previous)
    throw Error("Use --resume to keep the reviewed profile intact.");
  const origin = git("remote", "get-url", "origin");
  const repository = origin.match(
    /^(?:git@github\.com:|https:\/\/github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?$/,
  )?.[1];
  if (repository?.toLowerCase() !== config.repository.toLowerCase())
    throw Error("Git origin and configured GitHub repository differ.");
  if (!resume && git("status", "--porcelain"))
    throw Error(
      "Commit reviewed public changes first; the runner never stages or commits files.",
    );
  if (
    profile &&
    !resume &&
    (git("rev-parse", "HEAD") !== sha ||
      git("branch", "--show-current") !== "main")
  )
    throw Error("Start on main at the reviewed source.");
  if (
    selected.some((s) =>
      ["release", "cli", "images", "pages", "server", "report"].includes(s),
    )
  ) {
    requireReleaseSource(sha, (args) => git(...args));
    const existing = git(
      "ls-remote",
      "origin",
      `refs/tags/${tag}`,
      `refs/tags/${tag}^{}`,
    );
    if (
      existing &&
      ((profile && !resume) ||
        !existing.split("\n").some((line) => line.split(/\s/)[0] === sha))
    ) {
      throw Error(
        "Version already labels another source. Choose the next version explicitly before publication.",
      );
    }
  }
  const paths = git("ls-tree", "-rz", "--name-only", sha)
    .split("\0")
    .filter(Boolean);
  validateBuildPaths(paths);
  const publicText = command(
    "git",
    [
      "grep",
      "-I",
      "-h",
      "-e",
      "cf_",
      "-e",
      "github_pat_",
      "-e",
      "PRIVATE KEY",
      sha,
      "--",
    ],
    { cwd: root, allowNoMatch: true },
  );
  if (
    /cf_[A-Za-z0-9_-]{25,}|github_pat_[A-Za-z0-9_]{30,}|-----BEGIN (?:RSA |OPENSSH )?PRIVATE KEY/.test(
      publicText,
    )
  )
    throw Error(
      "Possible credential in public source; inspect before publication.",
    );

  let settings, rolloverSpaces;
  function currentSettings() {
    const text = readFileSync(privatePath(root, configPath), "utf8");
    return profileConfig(
      root,
      validateConfig(root, parseJSON(text)),
      createHash("sha256").update(text).digest("hex"),
      directory,
    );
  }
  if (profile) {
    if (
      resume &&
      !priorState &&
      !(
        previous.initializing &&
        previous.stage === "preflight" &&
        !previous.done.length
      )
    )
      throw Error("Missing original stage checkpoint.");
    if (resume) checkReceipts(previous, state);
    settings = currentSettings();
    if (
      readFileSync(configPath, "utf8") !== configText ||
      (resume && previous.config_hash !== settings.hash)
    )
      throw Error(
        "Checkpoint configuration changed. Reconcile locally before resuming.",
      );
    config = settings.config;
    prepareVerification(config, repository, full);
    if (!state.completed.report) {
      const [exe, file] = config.hooks.report;
      try {
        const review = parseJSON(
          command(exe, [path.resolve(root, file), "--check", sha], {
            cwd: root,
          }),
        );
        if (
          review.verified !== true ||
          review.sha !== sha ||
          review.version !== version ||
          review.spaces !== 2
        )
          throw Error();
        if ([1, 2].includes(review.rollover_spaces))
          rolloverSpaces = review.rollover_spaces;
      } catch {
        throw Error(
          "Delivery review missing. Prepare and check both targets before launch.",
        );
      }
    }
    // A new plan must never adopt a previous release or a previously pushed tag.
    if (!resume && git("tag", "--list", tag))
      throw Error("Existing tag. Reconcile the version before launch.");
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    if (flags.has("--reconciled")) reconcileLocks(root, directory, previous);
    job = beginPipeline({
      root,
      directory,
      sha,
      version,
      profile,
      previous,
      hash: settings.hash,
      resume,
      desktop: settings.notify,
      supersede: values["--supersede"],
    });
  }
  const save = () => writePrivate(root, stateFile, state);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  unlock = acquireLock(root, path.join(directory, "runner.lock"));
  if (
    (existsSync(stateFile) ? readFileSync(stateFile, "utf8") : null) !==
    priorState
  )
    throw Error("Checkpoint changed while obtaining lock. Inspect --status.");
  save();
  job?.ready(rolloverSpaces);
  let activeStage;
  const gh = githubClient({
    cwd: root,
    repository: config.repository,
    onRetry(reason) {
      if (job) job.retryQuery(activeStage, reason);
      else console.log("Retrying GitHub query (" + reason + ").");
    },
  });
  const remoteSHA = () =>
    git("ls-remote", "origin", "refs/heads/main").split(/\s/)[0];
  async function releaseExists() {
    const r = await gh([
      "api",
      `repos/${config.repository}/releases/tags/${tag}`,
    ]);
    if (
      profile &&
      (r.body ?? "").trim().replaceAll("\r\n", "\n") !==
        git("show", sha + ":docs/releases/" + tag + ".md").replaceAll(
          "\r\n",
          "\n",
        )
    )
      throw Error("Release notes differ from pinned source.");
    if (r.draft || r.prerelease || r.tag_name !== tag)
      throw Error("A published stable Release is required.");
    const ref = git(
      "ls-remote",
      "origin",
      `refs/tags/${tag}`,
      `refs/tags/${tag}^{}`,
    );
    if (!ref.split("\n").some((x) => x.split(/\s/)[0] === sha))
      throw Error("Remote tag does not resolve to the pinned source.");
    return r;
  }
  const context = {
    root,
    directory,
    sha,
    version,
    tag,
    repository,
    config,
    state,
    save,
    gh,
    remoteSHA,
    releaseExists,
    completed: state.completed,
    full,
  };
  function checkSettings() {
    if (
      git("remote", "get-url", "origin") !== origin ||
      currentSettings().hash !== settings.hash
    )
      throw Error(
        "Checkpoint configuration changed. Inspect original targets.",
      );
  }
  function retryRunner(stage) {
    if (!profile || state.completed[stage]) return;
    return (run) =>
      retryUnassignedJob({
        stage,
        run,
        state,
        gh,
        save,
        async beforeRetry(target) {
          checkSettings();
          if (remoteSHA() !== target)
            throw Error("Remote main moved outside this release.");
          if (stage === "cli") {
            const { assets } = await releaseExists();
            if (
              !Array.isArray(assets) ||
              assets.some((asset) =>
                asset.name.startsWith("coflow-" + tag + "-"),
              )
            )
              throw Error("Check existing CLI assets before retrying.");
          }
        },
      });
  }
  async function step(stage) {
    activeStage = stage;
    let result;
    if (profile && !["ci", "docs_ci", "checks"].includes(stage))
      checkSettings();
    if (stage === "checks") {
      if (!profile && git("rev-parse", "HEAD") !== sha)
        throw Error("Local checks require HEAD.");
      const checks = (cwd) => {
        for (const name of ["version:check", "docs:check", "typecheck"])
          command("npm", ["run", name], { cwd, timeout: 180000 });
        command(
          process.execPath,
          [
            "--test",
            ...paths.filter((p) => /^scripts\/[^/]+\.test\.mjs$/.test(p)),
          ],
          { cwd, timeout: 180000 },
        );
        if (paths.includes("apps/cli/Cargo.toml"))
          command(
            "cargo",
            ["test", "--locked", "--manifest-path", "apps/cli/Cargo.toml"],
            { cwd, timeout: 300000 },
          );
      };
      if (profile) isolated(context, checks);
      else checks(root);
      result = { verified: true };
    } else if (stage === "push") {
      if (profile && state.completed.push) {
        const head = remoteSHA();
        if (head !== sha && head !== state.docs_intent)
          throw Error("Remote main moved outside this release.");
        return;
      }
      if (remoteSHA() !== sha) git("push", "origin", sha + ":refs/heads/main");
      result = { verified: remoteSHA() === sha };
      if (!result.verified) throw Error("Remote main differs.");
    } else if (stage === "ci" || stage === "docs_ci") {
      const target = stage === "ci" ? sha : state.completed.docs.sha;
      const pinned =
        state[stage]?.id ??
        state.completed[stage]?.id ??
        previous?.runs?.[stage];
      const api = "repos/" + config.repository + "/actions/";
      let run;
      if (pinned !== undefined) {
        if (!Number.isSafeInteger(pinned) || pinned < 1)
          throw Error("Invalid CI run ID.");
        run = await gh(["api", api + "runs/" + pinned]);
        if (run.id !== pinned) throw Error("Workflow run ID changed.");
      } else {
        const data = await gh([
          "api",
          api +
            "workflows/ci.yml/runs?head_sha=" +
            target +
            "&event=push&branch=main&per_page=100",
        ]);
        const runs = data.workflow_runs.filter(
          (r) =>
            r.head_sha === target &&
            r.head_branch === "main" &&
            r.event === "push",
        );
        if (runs.length > 1)
          throw Error("Multiple matching CI runs. Check Actions.");
        if (!runs.length)
          throw new Waiting(stage + ": waiting for the exact main push run.");
        run = runs[0];
      }
      assertRunIdentity(run, target, { event: "push", workflow: "ci.yml" });
      if (
        !Number.isSafeInteger(run.id) ||
        run.id < 1 ||
        (run.repository &&
          run.repository.full_name?.toLowerCase() !==
            config.repository.toLowerCase())
      )
        throw Error("Invalid CI run identity.");
      if (!state[stage]) {
        state[stage] = { id: run.id };
        save();
      }
      if (run.status === "completed" && run.conclusion === "failure")
        await retryRunner(stage)?.(run);
      assertRun(run, target, { event: "push", workflow: "ci.yml" });
      if (run.status !== "completed") throw Waiting.forRun(stage, run);
      result = run;
    } else if (stage === "release") {
      // Resolve the remote ref first. Existing matching releases are adopted, never recreated.
      const remoteRef = git(
        "ls-remote",
        "origin",
        `refs/tags/${tag}`,
        `refs/tags/${tag}^{}`,
      );
      if (!remoteRef) {
        const localRefs = git("tag", "--list", tag);
        if (localRefs && git("rev-parse", tag + "^{commit}") !== sha)
          throw Error("Local tag conflicts with source.");
        if (!localRefs) git("tag", "-a", tag, sha, "-m", `CoFlow ${version}`);
        git("push", "origin", "refs/tags/" + tag);
      } else if (!remoteRef.split("\n").some((x) => x.split(/\s/)[0] === sha))
        throw Error("Remote tag conflicts with source.");
      const notes = git("show", `${sha}:docs/releases/${tag}.md`);
      if (!notes) throw Error("Versioned release notes are missing.");
      const listing = await gh([
        "api",
        `repos/${config.repository}/releases?per_page=100`,
      ]);
      if (!listing.some((r) => r.tag_name === tag)) {
        command(
          "gh",
          [
            "release",
            "create",
            tag,
            "--repo",
            config.repository,
            "--verify-tag",
            "--title",
            `CoFlow ${version}`,
            "--notes-file",
            "-",
          ],
          { cwd: root, input: notes },
        );
      }
      result = await releaseExists();
    } else if (stage === "cli") {
      result = await cliRelease({
        ...context,
        retryRunner: retryRunner(stage),
      });
    } else if (stage === "verify") {
      result = await verifySites({ ...context, images: state.images });
    } else if (stage === "docs") {
      result = publishEvidence({ ...context, images: state.images });
    } else if (["images", "pages"].includes(stage)) {
      await releaseExists();
      result = await workflow({
        root,
        name: stage,
        sha,
        repository: config.repository,
        state,
        save,
        gh,
        beforeDispatch() {
          if (remoteSHA() !== sha)
            throw Error("Dispatch requires remote main to equal the pinned source.");
        },
        inputs: stage === "images" ? { tag } : {},
      });
      if (stage === "images")
        state.images = await verifyImages(result, {
          version,
          sha,
          repository,
          profile,
        });
      if (stage === "pages")
        await verifyPages({ config, root, sha, version, paths });
    } else {
      await releaseExists();
      if (stage === "server" && (!state.images || !state.completed.images))
        throw Error(
          "Verify images first with --images; server selection does not implicitly publish images.",
        );
      if (
        stage === "report" &&
        (config.report_requires ?? []).some((s) => !state.completed[s])
      )
        throw Error("Requested reporting prerequisites are not verified.");
      const hook = config.hooks?.[stage];
      if (!hook) throw Error(`Configure the private ${stage} hook first.`);
      const proofContext = {
        schema_version: 1,
        stage,
        sha,
        version,
        tag,
        repository: config.repository,
        images: state.images,
        completed: state.completed,
        run_directory: directory,
      };
      if (stage === "server" && profile) {
        if (state.server_intent && !flags.has("--retry-server")) {
          if (!config.server_probe)
            throw Object.assign(Error("Server outcome unconfirmed."), {
              reason: "SERVER_UNCONFIRMED",
            });
          proofContext.probe_only = true;
        } else {
          state.server_intent = { requested_at: new Date().toISOString() };
          save();
        }
      }
      const receipt = parseJSON(
        command(hook[0], [path.resolve(root, hook[1])], {
          cwd: root,
          input: JSON.stringify(proofContext),
          timeout: 1200000,
        }),
      );
      if (profile && stage === "report" && receipt?.needs_ai)
        throw deliveryFailure(receipt);
      if (proofContext.probe_only && receipt.probe_verified !== true)
        throw Error("Server outcome unconfirmed.");
      result = requireHookProof(receipt, proofContext);
      if (
        profile &&
        stage === "server" &&
        (result.backup_decode_verified !== true ||
          result.health_verified !== true)
      )
        throw Error("Deployment did not verify backup or health.");
      if (
        profile &&
        stage === "report" &&
        (result.spaces !== 2 || result.reports !== 2)
      )
        throw Error("Delivery review failed. Inspect both receipts.");
    }
    state.completed[stage] = {
      ...result,
      verified_at: new Date().toISOString(),
    };
    save();
  }
  // Allow independent dispatches to proceed while other workflows are running.
  const batch = ["cli", "images", "pages"];
  const batches = selected.filter((s) => !batch.includes(s)).map((s) => [s]);
  const requestedBatch = batch.filter((s) => selected.includes(s));
  const after = batches.findIndex(([s]) => ["server", "report"].includes(s));
  if (requestedBatch.length)
    batches.splice(after < 0 ? batches.length : after, 0, requestedBatch);
  const deadline = () => Date.now() + seconds * 1000;
  let until = deadline(),
    firstFailure;
  for (const stages of batches) {
    if (
      firstFailure &&
      !(
        stages[0] === "server" &&
        state.completed.images &&
        (!profile || state.completed.cli)
      )
    )
      break;
    if (profile) until = deadline();
    const pending = new Set(stages);
    while (pending.size) {
      let waiting;
      for (const stage of pending) {
        const skip =
          state.completed[stage] && !["ci", "push", "docs_ci"].includes(stage);
        if (!skip) job?.update(stage, state);
        try {
          if (!skip) await step(stage);
          pending.delete(stage);
          if (!profile)
            console.log(
              stage + (skip ? ": previously verified" : ": verified"),
            );
          job?.update(stage, state, true);
        } catch (error) {
          if (
            stage === "server" &&
            state.server_intent &&
            !state.completed.server
          )
            error.reason = "SERVER_UNCONFIRMED";
          job?.update(stage, state, false, error);
          if (error instanceof Waiting && Date.now() + 15000 <= until) {
            waiting = error;
            if (!profile) console.log(error.message);
            continue;
          }
          if (
            !firstFailure ||
            (firstFailure instanceof Waiting && !(error instanceof Waiting))
          ) {
            firstFailure = error;
            failedStage = stage;
          }
          pending.delete(stage);
        }
      }
      if (waiting && pending.size) await sleep(15000);
    }
  }
  if (firstFailure) throw firstFailure;
  if (profile)
    checkReceipts(
      { sha, version, profile, done: profileStages, status: "completed" },
      state,
    );
  if (!job)
    console.log(
      "Selected stages complete. Checkpoints stay private; no automatic version bump, commit or follow-up deployment.",
    );
} catch (error) {
  failure = error;
  if (process.connected) {
    process.send({ error: safeFailure(error) });
    process.disconnect();
  } else if (!job) console.error(error.message);
  process.exitCode = error instanceof Waiting ? 2 : 1;
} finally {
  unlock?.();
  job?.finish(failure, failedStage);
}
