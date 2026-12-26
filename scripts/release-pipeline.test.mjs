import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

// These three functions run in the synthetic repo, including the detached child.
async function github() {
  const { readFileSync, writeFileSync, copyFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { QA_PRIVATE: dir, QA_SHA: sha } = process.env;
  const file = join(dir, "cloud.json");
  const cloud = JSON.parse(readFileSync(file));
  const [action, sub, ...args] = process.argv.slice(2);
  const run = (name, id, head = sha) => ({
    id,
    head_sha: head,
    head_branch: "main",
    run_attempt: 1,
    event: name === "ci" ? "push" : "workflow_dispatch",
    path: ".github/workflows/" + name + ".yml",
    created_at: new Date().toISOString(),
    status: "completed",
    conclusion: "success",
  });
  if (action === "api") {
    const url = new URL(sub, "https://example.test");
    if (url.pathname.endsWith("/ci.yml/runs")) {
      const target = url.searchParams.get("head_sha");
      const ci = run("ci", target === sha ? 1 : 5, target);
      if (target !== sha && process.env.QA_WAIT_DOCS)
        Object.assign(ci, { status: "in_progress", conclusion: null });
      return { workflow_runs: [ci] };
    }
    const workflow = url.pathname.match(/workflows\/([\w-]+)\.yml\/runs$/);
    if (workflow) {
      const existing = cloud.runs[workflow[1]];
      return { workflow_runs: existing ? [existing] : [] };
    }
    if (sub.includes("/actions/runs/"))
      return Object.values(cloud.runs).find((r) => sub.endsWith("/" + r.id));
    if (sub.includes("/releases/tags/")) return cloud.release;
    if (sub.endsWith("/releases?per_page=100"))
      return cloud.release ? [cloud.release] : [];
  }
  if (action === "release" && sub === "create" && !cloud.release) {
    cloud.release = {
      tag_name: args[0],
      draft: false,
      prerelease: false,
      body: readFileSync(0, "utf8"),
      assets: [],
    };
  } else if (action === "workflow" && sub === "run") {
    const name = args[0].replace(".yml", "");
    if (cloud.runs[name]) throw Error("Duplicate dispatch");
    cloud.runs[name] = run(
      name,
      { "cli-release": 2, images: 3, pages: 4 }[name],
    );
    if (name === "cli-release" && args.includes("publish=true"))
      cloud.release.assets = cloud.assets;
  } else if (action === "release" && sub === "download") {
    const dest = args[args.indexOf("--dir") + 1];
    for (const { name } of cloud.release.assets)
      copyFileSync(join(dir, name), join(dest, name));
  } else throw Error("Unexpected fake GH request");
  writeFileSync(file, JSON.stringify(cloud));
  return {};
}

async function network() {
  const { createHash } = await import("node:crypto");
  const { readFileSync } = await import("node:fs");
  const digest = (data) =>
    "sha256:" + createHash("sha256").update(data).digest("hex");
  const platform = { architecture: "amd64", os: "linux" };
  const config = JSON.stringify({
    ...platform,
    config: {
      Labels: {
        "org.opencontainers.image.source": "https://github.com/example/project",
        "org.opencontainers.image.revision": process.env.QA_SHA,
        "org.opencontainers.image.version": "1.2.3",
      },
    },
  });
  const manifest = JSON.stringify({ config: { digest: digest(config) } });
  const index = JSON.stringify({
    manifests: [{ platform, digest: digest(manifest) }],
  });
  globalThis.fetch = async (url) => {
    const { hostname, pathname } = new URL(url);
    if (hostname === "ghcr.io") {
      if (pathname === "/token") return Response.json({ token: "synthetic" });
      if (pathname.endsWith("/" + digest(manifest)))
        return new Response(manifest);
      if (pathname.endsWith("/" + digest(config))) return new Response(config);
      return new Response(index, {
        headers: { "docker-content-digest": digest(index) },
      });
    }
    const demo = hostname === "example.github.io";
    if (!demo && hostname !== "private.example.test")
      throw Error("Network disabled");
    const route = pathname.replace(/^\/project\//, "/");
    if (route === "/api/v1/health")
      return Response.json({ mode: "team", status: "ok", version: "1.2.3" });
    if (route.startsWith("/api/"))
      return new Response("", { status: demo ? 404 : 401 });
    if (route.startsWith("/agent/")) {
      const file = route
        .replace("/agent/coflow/", "skills/coflow/")
        .replace("/agent/openapi.yaml", "docs/openapi.yaml")
        .replace("/agent/install-cli.sh", "scripts/install-cli.sh");
      return new Response(readFileSync(file));
    }
    return new Response("Synthetic app");
  };
}

async function hook() {
  const { appendFileSync, readFileSync } = await import("node:fs");
  const proof = {
    verified: true,
    sha: process.env.QA_SHA,
    version: "1.2.3",
    spaces: 2,
  };
  if (process.argv[2] === "--check") return proof;
  const { stage, completed } = JSON.parse(readFileSync(0, "utf8"));
  if (
    stage === "report" &&
    (!completed.verify?.verified ||
      completed.docs_ci?.conclusion !== "success" ||
      completed.docs_ci?.head_sha !== completed.docs?.sha)
  )
    throw Error("Missing deployment and documentation proof");
  appendFileSync(process.env.QA_PRIVATE + "/hooks.log", stage + "\n");
  return {
    ...proof,
    backup_decode_verified: true,
    health_verified: true,
    reports: 2,
    detail: "private-synthetic-only",
  };
}

function fixture(t, profile = "standard") {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "coflow-pipeline-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, ".local/release");
  const bin = join(dir, "bin");
  const put = (file, data, mode = 0o600) => {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(file, data, { mode });
  };
  const read = (file) => JSON.parse(readFileSync(file, "utf8"));
  const realGit = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
  const env = {
    HOME: dir,
    TMPDIR: tmpdir(),
    PATH: [bin, dirname(process.execPath), "/usr/bin", "/bin"].join(":"),
    GIT_ALLOW_PROTOCOL: "file",
    GIT_CONFIG_NOSYSTEM: "1",
    QA_PRIVATE: dir,
    QA_GIT: realGit,
    QA_REMOTE: join(dir, "upstream.git"),
  };
  const git = (...args) =>
    execFileSync(realGit, args, {
      cwd: root,
      env,
      encoding: "utf8",
      stdio: "pipe",
    }).trim();
  const remote = (ref) => git("--git-dir=" + env.QA_REMOTE, "rev-parse", ref);
  for (const name of ["release", "prepare-image-release.mjs"])
    cpSync(new URL("./" + name, import.meta.url), join(root, "scripts", name), {
      recursive: true,
    });
  const files = {
    ".gitignore": ".local/\n",
    VERSION: "1.2.3\n",
    "docs/releases/v1.2.3.md": "# Synthetic release\n",
    "docs/VERIFICATION.md": "# Verification\n\n## 1.2.2 Previous\n",
    "docs/openapi.yaml": "openapi: 3.1.0\n",
    "skills/coflow/SKILL.md": "# Test skill\n",
    "skills/coflow/manifest.json": '{"version":"2.0.0"}',
    "skills/coflow/references/guide.md": "# Test guide\n",
    "apps/cli/Cargo.toml": '[package]\nname="coflow"\nversion="1.2.3"\n',
    "scripts/synthetic.test.mjs":
      'import test from "node:test"; test("local",()=>{});',
    "scripts/install-cli.sh": `set -eu
[[ "$1" == --version && "$2" == v1.2.3 && "$3" == --bin-dir && "$5" == --no-path ]]
mkdir "$4"
printf '#!/bin/sh\\necho 1.2.3\\n' >"$4/coflow"
chmod 755 "$4/coflow"
`,
  };
  for (const [file, contents] of Object.entries(files))
    put(join(root, file), contents);
  put(
    join(bin, "git"),
    `#!/bin/sh
set -eu
case "$1" in
  push|ls-remote)
    action="$1"; test "$2" = origin; shift 2
    if test "$action" = push; then printf '%s\\n' "$@" >> "$QA_PRIVATE/pushes.log"; fi
    exec "$QA_GIT" "$action" "$QA_REMOTE" "$@" ;;
  *) exec "$QA_GIT" "$@" ;;
esac
`,
    0o700,
  );
  for (const name of ["cargo", "npm"])
    put(join(bin, name), "#!/bin/sh\nexit 0\n", 0o700);
  put(
    join(bin, "gh"),
    "#!/usr/bin/env node\n(" +
      github.toString() +
      ")().then(value=>console.log(JSON.stringify(value)));",
    0o700,
  );
  put(join(dir, "network.mjs"), "await (" + network.toString() + ")();");
  put(
    join(dir, "hook.mjs"),
    "console.log(JSON.stringify(await (" + hook.toString() + ")()));",
  );
  const adapter = ["node", ".local/release/hook.mjs"];
  const driver = join(dir, "browser.cjs");
  put(
    driver,
    `
    const loc={first:()=>loc,filter:()=>loc,locator:()=>loc,waitFor(){},fill(){},click(){},innerText:()=>"CLI v1.2.3 · Skill v2.0.0"};
    module.exports.chromium={executablePath:()=>process.execPath,launch:()=>({
      newPage:()=>({keyboard:{press(){}},setDefaultTimeout(){},on(){},setViewportSize(){},waitForFunction(){},
        route(){},locator:()=>loc,close(){},goto:()=>({status:()=>200})}),
      close:async()=>{},
    })};
  `,
  );
  put(
    join(dir, "pipeline.json"),
    JSON.stringify({
      notify: false,
      report_hook: adapter,
      playwright_path: driver,
    }),
  );
  put(
    join(dir, "config.json"),
    JSON.stringify({
      schema_version: 1,
      repository: "example/project",
      branch: "main",
      pages_url: "https://example.github.io/project/",
      server: { service_url: "https://private.example.test" },
      hooks: { server: adapter },
    }),
  );
  const cloud = { assets: [], runs: {} };
  for (const platform of ["linux-amd64", "macos-arm64"]) {
    const name = "coflow-v1.2.3-" + platform;
    put(join(dir, name, "coflow"), "#!/bin/sh\necho 1.2.3\n");
    const archive = execFileSync("tar", ["-czf", "-", name], { cwd: dir });
    const sum = createHash("sha256").update(archive).digest("hex");
    for (const [suffix, content] of [
      ["", archive],
      [".sha256", sum + "  " + name + ".tar.gz\n"],
    ]) {
      const file = name + ".tar.gz" + suffix;
      put(join(dir, file), content);
      cloud.assets.push({
        name: file,
        size: content.length,
        state: "uploaded",
        digest: "sha256:" + createHash("sha256").update(content).digest("hex"),
      });
    }
  }
  put(join(dir, "cloud.json"), JSON.stringify(cloud));
  git("init", "-q", "--bare", env.QA_REMOTE);
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Synthetic QA");
  git("config", "user.email", "qa@example.test");
  git("remote", "add", "origin", "https://github.com/example/project.git");
  git("add", ".");
  git("commit", "-qm", "Synthetic release");
  const sha = git("rev-parse", "HEAD");
  env.QA_SHA = sha;
  const checkpoint = join(dir, "runs", "v1.2.3-" + sha.slice(0, 12));
  const start = [
    "--profile",
    profile,
    "--source",
    sha,
    "--reviewed",
    "--execute",
  ];
  const expectExit = (code, ...args) => {
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      [
        "--import",
        join(dir, "network.mjs"),
        "scripts/release/run.mjs",
        ...args,
      ],
      { cwd: root, env, encoding: "utf8", timeout: 30000 },
    );
    assert.equal(status, code, stderr || stdout);
    return JSON.parse(stdout);
  };
  const invoke = (...args) => expectExit(0, ...args);
  return {
    root,
    dir,
    env,
    git,
    remote,
    read,
    sha,
    checkpoint,
    start,
    expectExit,
    invoke,
  };
}

test("detached full release publishes isolated evidence, reports once and remains queryable by pinned source", async (t) => {
  const { dir, git, remote, read, sha, checkpoint, start, invoke } = fixture(
    t,
    "full",
  );
  const started = invoke(...start);
  assert.equal(started.status, "running");
  assert.equal(started.sha, sha);
  const until = Date.now() + 30000;
  while (
    Date.now() < until &&
    (existsSync(join(dir, "pipeline.lock")) ||
      !existsSync(join(checkpoint, "notification.json")))
  )
    await sleep(50);
  const status = invoke("--status");
  assert.equal(status.status, "completed", JSON.stringify(status));
  assert.equal(status.progress, "12/12");
  assert.equal(status.needs_ai, false);
  assert.equal(status.sha, sha);
  assert.equal(status.docs_sha, remote("refs/heads/main"));
  assert.equal(remote("refs/tags/v1.2.3^{commit}"), sha);
  assert.equal(git("rev-parse", "HEAD"), status.docs_sha);
  assert.equal(
    git("diff", "--name-only", sha, status.docs_sha),
    "docs/VERIFICATION.md",
  );
  const evidence = git("show", status.docs_sha + ":docs/VERIFICATION.md");
  assert.match(evidence, /1\.2\.3 发布验收/);
  assert.doesNotMatch(evidence, /private/);
  const { completed } = read(join(checkpoint, "state.json"));
  assert.equal(Object.keys(completed).length, 12);
  assert.equal(completed.cli.assets.length, 4);
  assert.equal(completed.verify.http_checks, 59);
  assert.equal(completed.verify.browser_checks, 48);
  assert.equal(completed.docs_ci.head_sha, status.docs_sha);
  assert.equal(completed.report.reports, 2);
  assert.equal(
    read(join(checkpoint, "notification.json")).desktop_accepted,
    false,
  );
  assert.deepEqual(invoke("--resume", "--execute"), status);
  assert.equal(
    readFileSync(join(dir, "hooks.log"), "utf8"),
    "server\nreport\n",
  );
  assert(!existsSync(join(checkpoint, "runner.lock")));
});

test("resuming a pending docs CI preserves staged edits, never republishes and reports only after success", (t) => {
  const { root, dir, env, git, remote, sha, start, expectExit, invoke } =
    fixture(t);
  env.QA_WAIT_DOCS = "1";
  const waiting = expectExit(2, ...start, "--wait", "--wait-seconds", "1");
  assert.equal(waiting.status, "waiting");
  assert.equal(waiting.stage, "docs_ci");
  assert.equal(waiting.progress, "10/12");
  const docs = remote("refs/heads/main");
  assert.equal(waiting.docs_sha, docs);
  assert.equal(readFileSync(join(dir, "hooks.log"), "utf8"), "server\n");
  const pushes = () =>
    readFileSync(join(dir, "pushes.log"), "utf8").trim().split("\n");
  const published = [
    sha + ":refs/heads/main",
    "refs/tags/v1.2.3",
    docs + ":refs/heads/main",
  ];
  assert.deepEqual(pushes(), published);
  writeFileSync(join(root, "follow-up.md"), "New staged work\n");
  git("add", "follow-up.md");
  delete env.QA_WAIT_DOCS;
  const result = invoke("--resume", "--execute", "--wait");
  assert.equal(result.status, "completed");
  assert.equal(result.progress, "12/12");
  assert.equal(result.sha, sha);
  assert.equal(result.docs_sha, docs);
  assert.equal(remote("refs/heads/main"), docs);
  assert.equal(git("rev-parse", "HEAD"), docs);
  assert.equal(git("status", "--porcelain"), "A  follow-up.md");
  assert.equal(git("show", ":follow-up.md"), "New staged work");
  assert.deepEqual(pushes(), published);
  assert.equal(
    readFileSync(join(dir, "hooks.log"), "utf8"),
    "server\nreport\n",
  );
});
