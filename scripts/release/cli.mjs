import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { assertRun, command, privatePath, workflow } from "./core.mjs";

const platforms = ["linux-amd64", "macos-arm64"];
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

function releaseAssets(release, names) {
  if (!Array.isArray(release.assets))
    throw Error("Cannot determine the existing CLI release assets.");
  const assets = release.assets.filter((a) => names.includes(a.name));
  if (new Set(assets.map((a) => a.name)).size !== assets.length)
    throw Error(
      "Ambiguous CLI assets. Reconcile the release before continuing.",
    );
  return assets;
}

function verifyFiles(directory, assets, archives) {
  const proof = assets.map(({ name, size, state, digest: expected }) => {
    const file = join(directory, name);
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.size !== size || !size || state !== "uploaded")
      throw Error("Incomplete CLI download.");
    const hash = "sha256:" + digest(readFileSync(file));
    if (expected && expected !== hash)
      throw Error("CLI download does not match the release digest.");
    return { name, size, digest: hash };
  });
  for (const archive of archives) {
    const sum = readFileSync(join(directory, archive + ".sha256"), "utf8")
      .trim()
      .split(/[ \t]+/);
    const expected = proof.find((a) => a.name === archive).digest;
    if (
      sum.length !== 2 ||
      sum[1] !== archive ||
      "sha256:" + sum[0] !== expected
    )
      throw Error("CLI archive checksum or filename mismatch.");
  }
  return proof;
}

function installPinned(root, directory, sha, tag, version) {
  const platform = {
    "linux-x64": "linux-amd64",
    "darwin-arm64": "macos-arm64",
  }[process.platform + "-" + process.arch];
  if (!platform) return null;
  // A detached run may outlive its checkout. Never use the working tree's installer
  // or expose the operator's account, CLI installation or tokens to the test.
  const script = command("git", ["show", sha + ":scripts/install-cli.sh"], {
    cwd: root,
  });
  const bin = join(directory, "bin");
  const env = {
    HOME: directory,
    TMPDIR: directory,
    PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
    COFLOW_AUTO_UPDATE: "0",
  };
  const options = { cwd: directory, env, stdio: "pipe", timeout: 30000 };
  try {
    execFileSync(
      "bash",
      ["-s", "--", "--version", tag, "--bin-dir", bin, "--no-path"],
      {
        ...options,
        input: script,
        timeout: 300000,
      },
    );
    const binary = join(bin, "coflow");
    const name = `coflow-${tag}-${platform}`;
    const expected = execFileSync(
      "tar",
      ["-xOzf", name + ".tar.gz", name + "/coflow"],
      {
        ...options,
        maxBuffer: 64 * 1024 * 1024,
      },
    );
    if (
      !lstatSync(binary).isFile() ||
      !readFileSync(binary).equals(expected) ||
      (script.includes(".coflow-managed") &&
        readFileSync(join(bin, ".coflow-managed"), "utf8").trim() !==
          digest(expected)) ||
      execFileSync(binary, ["--version"], options).toString().trim() !== version
    )
      throw Error();
  } catch {
    throw Error(
      "Pinned CLI installer, installed binary or version check failed.",
    );
  }
  return platform;
}

export async function cliRelease({
  root,
  directory,
  sha,
  tag,
  version,
  repository,
  state,
  save,
  gh,
  remoteSHA,
  releaseExists,
  retryRunner,
}) {
  const ci = state.completed.ci;
  if (ci?.status !== "completed" || ci.conclusion !== "success")
    throw Error("A successful source CI run is required for CLI publication.");
  assertRun(ci, sha, { event: "push", workflow: "ci.yml" });
  const archives = platforms.map((p) => `coflow-${tag}-${p}.tar.gz`);
  const names = archives.flatMap((a) => [a, a + ".sha256"]);
  const name = "cli-release";
  // Once intent is recorded, poll only the workflow until it finishes.
  let assets = state.workflows[name]
    ? []
    : releaseAssets(await releaseExists(), names);
  let run;
  if (assets.length !== names.length) {
    run = await workflow({
      root,
      name,
      sha,
      repository,
      state,
      save,
      gh,
      retryRunner,
      inputs: { tag, publish: "true" },
      // Use the same read that precedes saving the dispatch intent. A release
      // may already have some files while a previous upload is still running.
      adopt(runs) {
        const pending = runs.filter((r) => r.status !== "completed");
        if (pending.length > 1)
          throw Error(
            "Multiple CLI runs in progress. Reconcile before continuing.",
          );
        if (pending.length === 1) {
          if (!Number.isSafeInteger(pending[0].id) || pending[0].id < 1)
            throw Error("Cannot identify the pending CLI run.");
          return pending[0];
        }
        if (assets.length || runs.length)
          throw Error(
            "Partial CLI assets or prior dispatch. Check existing artifacts before retrying.",
          );
      },
      beforeDispatch() {
        if (remoteSHA() !== sha)
          throw Error(
            "CLI dispatch requires remote main to equal the pinned source.",
          );
      },
    });
    assets = releaseAssets(await releaseExists(), names);
  }
  if (assets.length !== names.length)
    throw Error(
      "CLI release is missing expected files after the workflow finished.",
    );
  privatePath(root, directory, { directory: true });
  const work = mkdtempSync(join(directory, "cli-"));
  try {
    await gh(
      [
        "release",
        "download",
        tag,
        "--repo",
        repository,
        "--dir",
        work,
        ...names.flatMap((file) => ["--pattern", file]),
      ],
      false,
    );
    const files = verifyFiles(work, assets, archives);
    const platform = installPinned(root, work, sha, tag, version);
    return {
      verified: true,
      head_sha: sha,
      id: run?.id ?? null,
      run_attempt: run?.run_attempt ?? null,
      assets: files,
      installed_platform: platform,
      installed_version: platform ? version : null,
    };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
