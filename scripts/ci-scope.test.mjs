import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./ci-scope.mjs", import.meta.url));
const workflow = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");

test("only a single main push modifying the tracked verification document takes the short path", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "coflow-scope-"));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  const env = { HOME: cwd, TMPDIR: tmpdir(), PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1" };
  const git = (...args) =>
    execFileSync("git", args, {
      cwd,
      env,
      encoding: "utf8",
      stdio: "pipe",
    }).trim();
  const identity = ["-c", "user.name=Test", "-c", "user.email=ci@example.test"];
  function commit() {
    git("add", "-A");
    git(...identity, "commit", "--allow-empty", "-qm", "fixture");
    return git("rev-parse", "HEAD");
  }
  function check(before, after, expected, overrides = {}) {
    const output = execFileSync(process.execPath, [script], {
      cwd,
      encoding: "utf8",
      env: {
        ...env,
        GITHUB_EVENT_NAME: "push",
        GITHUB_REF: "refs/heads/main",
        GITHUB_SHA: after,
        PUSH_BEFORE: before,
        PUSH_FORCED: "false",
        ...overrides,
      },
    });
    assert.equal(output, `verification_only=${expected}\n`);
  }
  const file = join(cwd, "docs/VERIFICATION.md");
  git("init", "-q", "-b", "main");
  mkdirSync(join(cwd, "docs"));
  const initial = commit();
  writeFileSync(file, "First\n");
  const base = commit();
  check(initial, base, false);
  writeFileSync(file, "Second\n");
  const head = commit();
  check(base, head, true);
  for (const override of [
    { GITHUB_EVENT_NAME: "pull_request" },
    { GITHUB_REF: "refs/heads/topic" },
    { PUSH_FORCED: "true" },
    { PUSH_BEFORE: "0".repeat(40) },
    { PUSH_BEFORE: "" },
    { GITHUB_SHA: base },
    { PATH: "" },
  ])
    check(base, head, false, override);
  check(head, commit(), false);
  writeFileSync(file, "Mixed\n");
  writeFileSync(join(cwd, "code.js"), "0\n");
  const mixedBase = git("rev-parse", "HEAD");
  const mixed = commit();
  check(mixedBase, mixed, false);
  writeFileSync(file, "Last commit only touches the verification document\n");
  const docs = commit();
  check(mixedBase, docs, false);
  check(mixed, docs, true);
  git("checkout", "-qb", "topic");
  writeFileSync(file, "Merged\n");
  commit();
  git("checkout", "-q", "main");
  git(...identity, "merge", "--no-ff", "-qm", "merge", "topic");
  const merge = git("rev-parse", "HEAD");
  check(docs, merge, false);
  rmSync(file);
  symlinkSync("../code.js", file);
  const link = commit();
  check(merge, link, false);
  rmSync(file);
  check(link, commit(), false);
});

test("only the scope job runs on the short path and PRs keep all three full jobs", () => {
  assert.match(workflow, /  push:\n    branches: \[main\]\n  pull_request:/);
  const scope = workflow.split("\n  scope:\n")[1].split("\n  web:\n")[0];
  assert.match(scope, /fetch-depth: 2/);
  assert.match(scope, /id: changes\n        if: github.event_name == 'push'/);
  assert.match(scope, /node scripts\/ci-scope\.mjs >> "\$GITHUB_OUTPUT"/);
  assert.match(scope, /node-version: 24\n          package-manager-cache: false/);
  assert.doesNotMatch(scope, /npm ci|cache: npm|cargo |go test/);
  const checks = scope
    .split("\n      - ")
    .slice(1)
    .filter((step) => step.includes("if: steps.changes.outputs.verification_only == 'true'"))
    .flatMap((step) => step.match(/run: .+/g) ?? []);
  assert.deepEqual(checks, ["run: npm run version:check", "run: npm run docs:check"]);
  const web = workflow.split("\n  web:\n")[1].split("\n  cli:\n")[0];
  assert.match(
    web,
    /run: npm ci\n      - run: npm run version:check\n      - run: npm run docs:check/,
  );
  for (const job of ["web", "cli", "api"]) {
    assert.ok(
      workflow.includes(
        `  ${job}:\n    needs: scope\n    if: needs.scope.outputs.verification_only != 'true'`,
      ),
    );
  }
});
