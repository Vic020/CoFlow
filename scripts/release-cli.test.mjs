import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { cliRelease } from "./release/cli.mjs";
import { Waiting } from "./release/core.mjs";

const version = "1.2.3",
  tag = "v" + version;
const digest = (data) => createHash("sha256").update(data).digest("hex");

function fixture(sha = "a".repeat(40)) {
  const state = {
    completed: {
      ci: {
        status: "completed",
        conclusion: "success",
        head_sha: sha,
        head_branch: "main",
        event: "push",
        path: ".github/workflows/ci.yml",
      },
    },
    workflows: {},
  };
  const remote = {
    assets: [],
    calls: [],
    runs: [],
    run: {
      id: 7,
      head_sha: sha,
      head_branch: "main",
      event: "workflow_dispatch",
      path: ".github/workflows/cli-release.yml",
      created_at: new Date().toISOString(),
      status: "queued",
      run_attempt: 1,
    },
  };
  let saved;
  const options = {
    version,
    tag,
    sha,
    repository: "example/synthetic",
    state,
    save() {
      saved = structuredClone(state);
    },
    remoteSHA: () => sha,
    releaseExists: async () => ({ tag_name: tag, assets: remote.assets }),
    async gh(args) {
      remote.calls.push(args);
      if (args[1]?.endsWith("/dispatches")) {
        assert(saved.workflows["cli-release"].requested_at);
        const marker = args
          .find((arg) => arg.startsWith("inputs[release_request]="))
          ?.split("=")[1];
        if (marker) {
          remote.run.display_title = "CLI " + tag + " · publish · " + marker;
          assert.equal(
            saved.workflows["cli-release"].request_title,
            remote.run.display_title,
          );
        }
        remote.runs.push(remote.run);
        if (remote.ack) return { workflow_run_id: remote.run.id };
        throw Error("Synthetic response loss after launch");
      }
      if (args[0] === "release" && args[1] === "download") {
        const work = args[args.indexOf("--dir") + 1];
        for (const [name, data] of remote.files) {
          assert(args.includes(name));
          writeFileSync(join(work, name), data);
        }
        return;
      }
      assert.equal(args[0], "api");
      if (args[1].includes("/workflows/cli-release.yml/runs?"))
        return { workflow_runs: remote.runs };
      assert(args[1].endsWith("/actions/runs/7"));
      return remote.run;
    },
  };
  return { remote, options };
}

// Build a local synthetic tag's installer and anonymous package files. No
// release credentials, actual installer/network, Git remotes or existing HOME.
function packages(t, extra = "") {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "coflow-release-cli-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const directory = join(root, ".local/release/run");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  mkdirSync(join(root, "scripts"));
  const pinnedWorkflow = ".github/workflows/cli-release.yml";
  mkdirSync(join(root, ".github/workflows"), { recursive: true });
  writeFileSync(
    join(root, pinnedWorkflow),
    readFileSync(new URL("../" + pinnedWorkflow, import.meta.url)),
  );
  const script = join(root, "scripts/install-cli.sh");
  writeFileSync(
    script,
    `set -eu
[[ "$1" == --version && "$2" == v1.2.3 && "$3" == --bin-dir && "$4" == "$HOME/bin" && "$5" == --no-path ]]
[[ "$HOME" == "$PWD" && "$COFLOW_AUTO_UPDATE" == 0 ]]
case "$(uname -s)" in
 Linux) name=coflow-v1.2.3-linux-amd64 ;;
 Darwin) name=coflow-v1.2.3-macos-arm64 ;;
esac
mkdir "$4"
tar -xOzf "$name.tar.gz" "$name/coflow" >"$4/coflow"
chmod 755 "$4/coflow"
printf '%s\\n' '${digest("#!/bin/sh\necho 1.2.3\n")}' >"$4/.coflow-managed"
${extra}
`,
  );
  const git = (...args) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  git("init", "-b", "main");
  git("add", "scripts/install-cli.sh", pinnedWorkflow);
  git(
    "-c",
    "user.name=Synthetic QA",
    "-c",
    "user.email=qa@example.test",
    "-c",
    "commit.gpgSign=false",
    "-c",
    "core.hooksPath=/dev/null",
    "commit",
    "-m",
    "Synthetic installer",
  );
  const f = fixture(git("rev-parse", "HEAD"));
  writeFileSync(script, "exit 77\n");
  writeFileSync(
    join(root, pinnedWorkflow),
    "name: unreviewed worktree change\n",
  );
  Object.assign(f.options, { root, directory });
  const files = new Map();
  for (const platform of ["linux-amd64", "macos-arm64"]) {
    const name = "coflow-" + tag + "-" + platform;
    mkdirSync(join(root, name));
    writeFileSync(join(root, name, "coflow"), "#!/bin/sh\necho 1.2.3\n");
    const data = execFileSync("tar", ["-czf", "-", name], { cwd: root });
    files.set(name + ".tar.gz", data);
    files.set(
      name + ".tar.gz.sha256",
      Buffer.from(digest(data) + "  " + name + ".tar.gz\n"),
    );
  }
  f.remote.files = files;
  f.upload = () => {
    f.remote.assets = Array.from(files, ([name, data]) => ({
      name,
      size: data.length,
      state: "uploaded",
      digest: "sha256:" + digest(data),
    }));
  };
  return f;
}

test("CLI dispatch records intent first, resumes on a pending workflow and verifies both platforms", async (t) => {
  const { options, remote, upload } = packages(t);
  await assert.rejects(cliRelease(options), /outcome uncertain/);
  remote.runs.unshift({
    ...remote.run,
    id: 8,
    display_title: "CLI v0.8.1 · publish · somebody",
  });
  await assert.rejects(cliRelease(options), Waiting);
  assert.equal(options.state.workflows["cli-release"].id, 7);
  const marker = remote.run.display_title.split(" · ").at(-1);
  assert.match(marker, /^[a-f\d-]{36}$/);
  assert.deepEqual(
    remote.calls.filter((a) => a[1]?.endsWith("/dispatches")),
    [
      [
        "api",
        "repos/example/synthetic/actions/workflows/cli-release.yml/dispatches",
        "--method",
        "POST",
        "-H",
        "X-GitHub-Api-Version: 2026-03-10",
        "-f",
        "ref=main",
        "-f",
        "inputs[tag]=v1.2.3",
        "-f",
        "inputs[publish]=true",
        "-f",
        "inputs[release_request]=" + marker,
      ],
    ],
  );
  Object.assign(remote.run, { status: "completed", conclusion: "success" });
  upload();
  const proof = await cliRelease(options);
  assert.equal(proof.id, 7);
  assert.equal(proof.verified, true);
  assert.equal(proof.assets.length, 4);
  if (
    ["darwin-arm64", "linux-x64"].includes(
      process.platform + "-" + process.arch,
    )
  )
    assert.equal(proof.installed_version, version);
  assert.deepEqual(readdirSync(options.directory), []);
});

test("CLI dispatch binds the returned ID before polling and supports older workflow definitions", async () => {
  const { options, remote } = fixture();
  remote.ack = true;
  await assert.rejects(cliRelease(options), Waiting);
  const record = options.state.workflows["cli-release"];
  assert.equal(record.dispatch_run_id, 7);
  assert.equal(record.id, 7);
  assert.equal(record.request_title, undefined);
  assert.equal(remote.calls.filter((a) => a[1].includes("/runs?")).length, 1);
  assert.equal(
    remote.calls.at(-1)[1],
    "repos/example/synthetic/actions/runs/7",
  );
  remote.run.id = 99;
  await assert.rejects(cliRelease(options), /identity changed/);
  assert.equal(
    remote.calls.filter((a) => a[1].endsWith("/dispatches")).length,
    1,
  );
});

test("a lost dispatch acknowledgement never authorizes a coincident same-SHA CLI run", async (t) => {
  for (const pinned of [false, true]) {
    const { options, remote } = pinned ? packages(t) : fixture();
    let retries = 0;
    options.retryRunner = () => {
      retries++;
    };
    await assert.rejects(cliRelease(options), /outcome uncertain/);
    const record = options.state.workflows["cli-release"];
    Object.assign(remote.run, {
      display_title: "CLI v0.8.1 · publish · other-worker",
      status: "completed",
      conclusion: "failure",
    });
    await assert.rejects(
      cliRelease(options),
      pinned ? Waiting : /dispatch unconfirmed/,
    );
    assert.equal(record.id, undefined);
    assert.equal(retries, 0);
    if (pinned) {
      remote.run.display_title = record.request_title;
      remote.runs.push({ ...remote.run, id: 8 });
      await assert.rejects(cliRelease(options), /multiple matching/);
      assert.equal(record.id, undefined);
    }
    assert.equal(
      remote.calls.filter((a) => a[1].endsWith("/dispatches")).length,
      1,
    );
  }
});

test("CLI adopts an active upload even with partial assets and never retries an incomplete upload", async () => {
  const { options, remote } = fixture();
  remote.runs.push(remote.run);
  remote.assets.push({ name: "coflow-v1.2.3-linux-amd64.tar.gz" });
  await assert.rejects(cliRelease(options), Waiting);
  assert.equal(options.state.workflows["cli-release"].id, 7);
  Object.assign(remote.run, { status: "completed", conclusion: "success" });
  await assert.rejects(cliRelease(options), /missing expected files/);
  assert(remote.calls.every((a) => a[0] === "api"));
});

test("CLI does not dispatch on drift, ambiguity, existing files or uncertain source", async () => {
  const { options, remote } = fixture();
  const asset = { name: "coflow-v1.2.3-linux-amd64.tar.gz" };
  remote.runs = [remote.run, { ...remote.run, id: 8 }];
  await assert.rejects(cliRelease(options), /Multiple CLI/);
  remote.runs = [{ ...remote.run, head_sha: "b".repeat(40) }];
  await assert.rejects(cliRelease(options), /Workflow identity/);
  remote.runs = [{ ...remote.run, id: null }];
  await assert.rejects(cliRelease(options), /pending CLI run/);
  remote.runs = [{ ...remote.run, status: "completed" }];
  await assert.rejects(cliRelease(options), /prior dispatch/);
  remote.runs = [];
  remote.assets = [asset];
  await assert.rejects(cliRelease(options), /Partial CLI/);
  remote.assets = [asset, asset];
  await assert.rejects(cliRelease(options), /Ambiguous/);
  remote.assets = undefined;
  await assert.rejects(cliRelease(options), /Cannot determine/);
  remote.assets = [];
  options.remoteSHA = () => "b".repeat(40);
  await assert.rejects(cliRelease(options), /remote main/);
  options.state.completed.ci.head_sha = "b".repeat(40);
  await assert.rejects(cliRelease(options), /Workflow identity/);
  assert(remote.calls.every((a) => a[0] === "api"));
  assert.deepEqual(options.state.workflows, {});
});

test("CLI rejects mismatched management marker even if the command reports the right version", async (t) => {
  if (
    !["darwin-arm64", "linux-x64"].includes(
      process.platform + "-" + process.arch,
    )
  )
    return t.skip("Installer requires a supported prebuilt platform.");
  const { options, upload } = packages(
    t,
    'echo incorrect >"$4/.coflow-managed"',
  );
  upload();
  await assert.rejects(cliRelease(options), /Pinned CLI installer/);
  assert.deepEqual(readdirSync(options.directory), []);
});

test("CLI revalidates existing assets and rejects modified downloads or wrong checksum filenames", async (t) => {
  const { options, remote, upload } = packages(t);
  upload();
  const proof = await cliRelease(options);
  assert.equal(proof.id, null);
  remote.assets[0].digest = "sha256:" + "0".repeat(64);
  await assert.rejects(cliRelease(options), /release digest/);
  const sum = "coflow-v1.2.3-macos-arm64.tar.gz.sha256";
  remote.files.set(
    sum,
    Buffer.from(
      remote.files.get(sum).toString().replace("macos-arm64", "linux-amd64"),
    ),
  );
  upload();
  await assert.rejects(cliRelease(options), /checksum or filename/);
  assert(remote.calls.every((a) => a[1] === "download"));
  assert.deepEqual(readdirSync(options.directory), []);
});
