import assert from "node:assert/strict";
import test from "node:test";
import { parsePermissionLink } from "../apps/web/lib/cli-browser-operation.ts";
import { hasBusinessRead, permissionModules, permissionReview, scopeChanges, toggleScope } from "../apps/web/lib/credential-scopes.ts";
import {
  reportPrompt,
  credentialFilePath,
  hasActiveReportToken,
  installationPrompt,
  credentialCapabilities,
} from "../apps/web/lib/report-prompt.ts";

test("capability profiles require both reads and writes and do not infer comments", () => {
  const reports = ["reports:read", "reports:write"];
  const todos = ["todos:read", "todos:write"];
  assert.equal(credentialCapabilities(reports).todos, false);
  assert.equal(credentialCapabilities(todos).reports, false);
  assert.equal(credentialCapabilities([...reports, ...todos]).collaboration, true);
  assert.equal(credentialCapabilities([...reports, ...todos]).comments, false);
  assert.equal(credentialCapabilities(["reports:write", "todos:write"]).collaboration, false);
  assert.equal(credentialCapabilities(["todos:read"]).readOnly, true);
  assert.equal(credentialCapabilities(["milestones:read"]).milestones, false);
  assert.equal(credentialCapabilities(["milestones:read", "milestones:write"]).milestones, true);
  assert.equal(credentialCapabilities(["milestones:read", "milestones:write"]).todos, false);
  assert.equal(credentialCapabilities(["calendar:read"]).calendar, false);
  assert.equal(credentialCapabilities(["calendar:read", "calendar:write"]).calendar, true);
  assert.equal(credentialCapabilities(["calendar:read", "calendar:write"]).reports, false);
});

test("installation declares actual scopes and keeps replacement consent opt-in", () => {
  const target = { team: "synthetic-team", member: "synthetic-member" };
  for (const locale of ["en", "zh-CN"]) {
    const initial = installationPrompt("https://coflow.example.test", "cf_synthetic_only", target, locale, { scopes: ["todos:read"] });
    const replacement = installationPrompt("https://coflow.example.test", "cf_synthetic_only", target, locale, { scopes: ["todos:read"], replaceExisting: true });
    assert.ok(initial.includes("todos:read") && !initial.includes("reports:write"));
    assert.ok(!initial.includes("reporting_mode=all") && !initial.includes("schema_version=2"));
    assert.ok(initial.includes("cf_synthetic_only") && replacement.includes(credentialFilePath("https://coflow.example.test", target)));
    assert.ok(locale === "en" ? initial.includes("ask before replacing") && replacement.includes("I authorize replacing") : initial.includes("先确认替换") && replacement.includes("我已授权"));
    assert.ok(locale === "en" ? initial.includes("Default to this single target") : initial.includes("默认只接入本目标"));
  }
  assert.throws(() => installationPrompt("https://coflow.example.test", "", target));
});

test("Skill registration uses a local directory and keeps automatic updates separate from credentials", () => {
  const origin = "https://coflow.example.test";
  const target = { team: "synthetic-team", member: "synthetic-member" };
  for (const locale of ["en", "zh-CN"]) {
    const setup = installationPrompt(origin, "cf_synthetic_only", target, locale);
    const sync = 'coflow update sync --skill-dir "<coflow-dir>" --json';
    assert.ok(setup.includes("metadata.version") && setup.includes(sync));
    assert.ok(setup.indexOf("metadata.version") < setup.indexOf(sync));
    assert.ok(setup.indexOf("/api/v1/meta") < setup.indexOf(sync));
    assert.ok(setup.includes("COFLOW_AUTO_UPDATE=0"));
    assert.ok(setup.includes("manifest.json"));
    assert.ok(setup.includes("references/installation.md"));
    assert.match(setup, locale === "en" ? /Preserve custom files/ : /保留自定义文件/);
    assert.match(setup, locale === "en" ? /Never send tokens or local paths to GitHub/ : /不向 GitHub 发送令牌或本地路径/);
    assert.ok(!reportPrompt(origin, "", false, target, locale).includes(sync));
    assert.ok(!reportPrompt(origin, "cf_synthetic_only", true, target, locale).includes(sync));
  }
});

test("repeat prompt contains identity and no empty or invented credential", () => {
  const prompt = reportPrompt("https://coflow.example.test", "", false, {
    team: "team-b",
    member: "member-vic",
  });
  assert.ok(
    prompt.includes("https://coflow.example.test/agent/coflow/SKILL.md"),
  );
  assert.ok(
    prompt.includes("team_id=team-b") &&
      prompt.includes("member_id=member-vic"),
  );
  assert.ok(prompt.includes("COFLOW_TOKEN"));
  assert.ok(!prompt.includes("我的凭证是"));
});
test("initial prompt can use a supplied credential; demo never includes it", () => {
  const secret = "cf_unit_test_only";
  assert.ok(
    reportPrompt("http://127.0.0.1:3000", secret, false).includes(secret),
  );
  assert.ok(
    !reportPrompt("http://127.0.0.1:3000", secret, true).includes(secret),
  );
});
test("only unexpired, unrevoked reporting tokens enable quick reporting", () => {
  const now = Date.parse("2026-10-24T00:00:00Z");
  const valid = {
    scopes: ["reports:write"],
    expires_at: "2026-11-01T00:00:00Z",
    revoked_at: null,
  };
  assert.equal(hasActiveReportToken([valid], now), true);
  for (const token of [
    { ...valid, scopes: ["reports:read"] },
    { ...valid, revoked_at: "2026-10-23T00:00:00Z" },
    { ...valid, expires_at: "2026-10-24T00:00:00Z" },
    { ...valid, expires_at: "invalid" },
  ])
    assert.equal(hasActiveReportToken([token], now), false);
  assert.equal(hasActiveReportToken([], now), false);
});

test("local paths isolate origin, port, team and member and cannot traverse parents", () => {
  const target = { team: "team-a", member: "member-a" };
  const path = credentialFilePath("https://COFLOW.example.test:443/", target);
  assert.equal(
    path,
    "~/.coflow/credentials/https%3A%2F%2Fcoflow.example.test/team-a/member-a.token",
  );
  assert.notEqual(
    path,
    credentialFilePath("http://coflow.example.test", target),
  );
  assert.notEqual(
    path,
    credentialFilePath("https://coflow.example.test:8443", target),
  );
  assert.notEqual(
    path,
    credentialFilePath("https://coflow.example.test", {
      ...target,
      team: "team-b",
    }),
  );
  assert.notEqual(
    path,
    credentialFilePath("https://coflow.example.test", {
      ...target,
      member: "member-b",
    }),
  );
  const unusual = credentialFilePath("http://[::1]:3000", {
    team: "../team",
    member: "../../member",
  });
  assert.ok(!unusual.includes("../"));
  assert.ok(unusual.includes("%2E%2E%2Fteam"));
  assert.equal(credentialFilePath("https://coflow.example.test"), null);
  assert.throws(() => credentialFilePath("file:///tmp/service", target));
  assert.throws(() =>
    credentialFilePath("https://user:secret@coflow.example.test", target),
  );
});

test("first-time and daily prompts share an exact path but only setup contains the secret", () => {
  const target = { team: "team-a", member: "member-a" };
  const origin = "http://127.0.0.1:3000";
  const path = credentialFilePath(origin, target);
  const setup = reportPrompt(origin, "cf_test_setup_only", false, target);
  const daily = reportPrompt(origin, "", false, target);
  assert.ok(setup.includes(path) && daily.includes(path));
  assert.ok(setup.includes("cf_test_setup_only"));
  assert.ok(setup.indexOf("/api/v1/health") < setup.indexOf("/api/v1/meta"));
  assert.ok(setup.includes("校验成功后"));
  assert.ok(
    setup.includes("700") &&
      setup.includes("600") &&
      setup.includes("不直接覆盖"),
  );
  assert.ok(
    !daily.includes("cf_test_setup_only") && !daily.includes("此前提供"),
  );
  assert.ok(daily.includes("按 Skill") && daily.includes("source_id"));
  assert.ok(daily.length < setup.length);
  assert.ok(!reportPrompt(origin, "", true, target).includes(".token"));
});

test("installation and reporting have separate authorization in both languages", () => {
  const target = { team: "synthetic-team", member: "synthetic-member" };
  for (const locale of ["en", "zh-CN"]) {
    const setup = reportPrompt(
      "https://coflow.example.test",
      "cf_synthetic_install",
      false,
      target,
      locale,
    );
    const daily = reportPrompt(
      "https://coflow.example.test",
      "",
      false,
      target,
      locale,
    );
    assert.ok(setup.includes("binding.json") && setup.includes("source_id"));
    assert.ok(
      setup.includes("team_id=synthetic-team") &&
        setup.includes("member_id=synthetic-member"),
    );
    assert.ok(
      daily.includes(credentialFilePath("https://coflow.example.test", target)),
    );
    assert.ok(!daily.includes("cf_synthetic_install"));
    assert.ok(
      locale === "en"
        ? setup.includes("Do not report during installation")
        : setup.includes("本次只安装，不上报"),
    );
    assert.ok(
      locale === "en"
        ? daily.includes("Report to CoFlow")
        : daily.includes("上报 CoFlow"),
    );
    const incomplete = reportPrompt(
      "https://coflow.example.test",
      "cf_synthetic_install",
      false,
      undefined,
      locale,
    );
    assert.ok(!incomplete.includes("binding.json"));
  }
});

test("offline Todo prompt is actionable without using preview URLs or synthetic identities", async () => {
  const { todoManagementPrompt } = await import(
    "../apps/web/lib/report-prompt.ts"
  );
  for (const locale of ["en", "zh-CN"]) {
    const prompt = todoManagementPrompt({
      mode: "offline-demo",
      origin: "http://127.0.0.1:3102",
      target: { team: "demo-team", member: "demo-alice" },
      locale,
    });
    assert.ok(
      prompt.includes("/api/v1/health") && prompt.includes("/api/v1/meta"),
    );
    assert.ok(prompt.includes("references/todos.md"));
    assert.ok(
      prompt.includes("operation_id") && prompt.includes("expected_revision"),
    );
    assert.ok(
      !prompt.includes("127.0.0.1") &&
        !prompt.includes("demo-team") &&
        !prompt.includes("demo-alice"),
    );
  }
});

test("Todo management keeps verified team identity and uses only a private credential reference", async () => {
  const { todoManagementPrompt } = await import(
    "../apps/web/lib/report-prompt.ts"
  );
  const target = { team: "synthetic-team", member: "synthetic-member" };
  const prompt = todoManagementPrompt({
    mode: "team",
    origin: "https://coflow.example.test",
    target,
    locale: "en",
    credential: "cf_must_not_leak",
  });
  assert.ok(
    prompt.includes("team_id=synthetic-team") &&
      prompt.includes("member_id=synthetic-member"),
  );
  assert.ok(
    prompt.includes(credentialFilePath("https://coflow.example.test", target)),
  );
  assert.ok(
    prompt.includes("COFLOW_TOKEN") && !prompt.includes("cf_must_not_leak"),
  );
  assert.throws(
    () => todoManagementPrompt({ mode: "team", locale: "en" }),
    /Missing/,
  );
});

test("Agent and offline draft payloads exclude server-owned fields and demo references", async () => {
  const { todoManagementPrompt } = await import(
    "../apps/web/lib/report-prompt.ts"
  );
  const task = {
    title: "Synthetic draft",
    body: "Synthetic description",
    source_id: "stable-draft",
    column_id: "demo-column",
    assignee_id: "demo-member",
    project_id: "demo-project",
    domains: ["demo-domain"],
    priority: "none",
    due_date: "",
    links: [],
    created_at: "",
    id: "must-not-copy",
    history: [],
  };
  for (const mode of ["team", "offline-demo"]) {
    const prompt = todoManagementPrompt({
      mode,
      origin: "https://coflow.example.test",
      target: { team: "team", member: "member" },
      locale: "en",
      task,
    });
    const payload = JSON.parse(prompt.slice(prompt.indexOf("\n{") + 1));
    assert.equal(payload.source_id, "stable-draft");
    assert.equal(payload.title, task.title);
    assert.ok(
      !("created_at" in payload) &&
        !("id" in payload) &&
        !("history" in payload),
    );
    if (mode === "offline-demo") {
      assert.ok(
        !("column_id" in payload) &&
          !("assignee_id" in payload) &&
          !("project_id" in payload) &&
          !("domains" in payload),
      );
    } else assert.equal(payload.column_id, task.column_id);
  }
  const demo = todoManagementPrompt({
    mode: "local-demo",
    origin: "http://localhost:8080",
    target: { team: "demo", member: "chen" },
    locale: "en",
  });
  assert.ok(
    demo.includes("mode=local-demo") &&
      !demo.includes("COFLOW_TOKEN") &&
      !demo.includes(".token"),
  );
});

test("credential scope changes follow write dependencies without mutating the saved snapshot", () => {
  const original = ["reports:read"];
  for (const module of permissionModules) {
    if (!("writeNeedsRead" in module)) continue;
    const expanded = toggleScope(original, module, "write", true);
    assert.deepEqual(scopeChanges(original, expanded), {
      added: [module.read, module.write], removed: [], changed: true,
    });
    assert.deepEqual(toggleScope(expanded, module, "read", false), original);
    assert.deepEqual(toggleScope(expanded, module, "write", false), [...original, module.read]);
    assert.deepEqual(toggleScope(expanded, module, "write", true), expanded);
  }
  assert.deepEqual(original, ["reports:read"]);
});

test("scope edits require a business read and compare grants independent of order", () => {
  assert.equal(hasBusinessRead(["comments:write", "activity:read", "reports:write"]), false);
  assert.equal(hasBusinessRead(["milestones:read"]), true);
  assert.equal(scopeChanges(["todos:read", "reports:read"], ["reports:read", "todos:read"]).changed, false);
  assert.deepEqual(scopeChanges(["todos:read", "reports:read"], ["reports:read", "reports:write"]), {
    added: ["reports:write"], removed: ["todos:read"], changed: true,
  });
});

test("permission review recomputes exact changes and rejects ambiguous drafts", () => {
  const id = "a".repeat(32);
  const path = "/tokens/" + id;
  const request = {
    expected_scopes: ["todos:read", "todos:write"],
    scopes: ["todos:read", "milestones:read"],
    confirm_expansion: true,
  };
  assert.deepEqual(permissionReview(path, request), {
    id, expected: request.expected_scopes, added: ["milestones:read"], removed: ["todos:write"],
  });
  assert.deepEqual(permissionReview(path, { ...request, scopes: ["todos:read"], confirm_expansion: false }).added, []);
  for (const invalid of [
    { confirm_expansion: false }, { expected_scopes: [] }, { scopes: ["todos:read", "todos:read"] },
    { scopes: ["todos:read", "context:write"] }, { scopes: ["todos:read", "invalid:read"] },
    { scopes: request.expected_scopes }, { confirmation: true },
  ]) assert.throws(() => permissionReview(path, { ...request, ...invalid }));
  assert.throws(() => permissionReview(path + "?extra", request));
  assert.throws(() => permissionReview("/tokens/other", request));
});

test("CLI permission links only preview same-site tracked permission requests", () => {
  const server = "https://coflow.example";
  const draft = {
    command: "auth permissions", method: "PATCH", path: "/tokens/" + "b".repeat(32),
    server, team_id: "team", user_id: "user", request_id: "c".repeat(32),
    expires_at: "2030-03-02T08:30:00Z", status: "pending",
    body: { expected_scopes: ["todos:read"], scopes: ["todos:read", "todos:write"], confirm_expansion: true },
  };
  const link = (patch) => "#permissions=" + encodeURIComponent(JSON.stringify({ ...draft, ...patch })).replaceAll("%20", "+");
  const parsed = parsePermissionLink(link({}), server);
  assert.deepEqual(permissionReview(parsed.path, parsed.body).added, ["todos:write"]);
  assert.throws(() => parsePermissionLink(link({}), "https://elsewhere.example"));
  for (const patch of [
    { command: "auth login" }, { method: "DELETE" }, { path: "/tokens/x/other" },
    { request_id: undefined }, { status: "rejected" }, { server: server + "/other" },
  ]) assert.throws(() => parsePermissionLink(link(patch), server));
  assert.throws(() => parsePermissionLink(link({}) + "&permissions=another", server));
});
