import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { runInNewContext } from "node:vm";
import { prepareVerification, verificationDraft, verifySites } from "./release/verify.mjs";

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "coflow-verification-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  const files = {
    "skills/coflow/SKILL.md": "# Pinned skill\n",
    "skills/coflow/references/guide.md": "# Guide\n",
    "skills/coflow/manifest.json": '{"version":"2.0.1"}',
    "scripts/install-cli.sh": "# Installer\n",
    "docs/openapi.yaml": "openapi: 3.1.0\n",
  };
  git("init", "-q");
  for (const [file, content] of Object.entries(files)) {
    const target = join(root, file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  git("add", ".");
  git(
    "-c",
    "user.name=Synthetic",
    "-c",
    "user.email=test@example.test",
    "commit",
    "-qm",
    "Fixture",
  );
  const sha = git("rev-parse", "HEAD");
  // The user's current checkout can change while a background release runs.
  writeFileSync(join(root, "skills/coflow/SKILL.md"), "New local work");
  const version = "1.2.3";
  const workflow = (name, id) => ({
    id,
    status: "completed",
    conclusion: "success",
    head_sha: sha,
    head_branch: "main",
    event: name === "ci" ? "push" : "workflow_dispatch",
    path: ".github/workflows/" + name + ".yml",
    html_url: "https://private.example.test/hidden",
  });
  const completed = {
    release: { tag_name: "v" + version, draft: false, prerelease: false, body: "sensitive" },
    ci: workflow("ci", 10),
    images: workflow("images", 11),
    pages: workflow("pages", 12),
    server: { verified: true, sha, version, logs: "sensitive" },
    cli: {
      verified: true,
      head_sha: sha,
      id: null,
      assets: Array(4).fill({ name: "sensitive" }),
    },
  };
  const config = {
    server: { service_url: "https://private.example.test" },
    pages_url: "https://example.github.io/project/",
  };
  const calls = [];
  const fixture = {
    root,
    version,
    sha,
    config,
    completed,
    repository: "example/project",
    calls,
    images: {
      api: "ghcr.io/example/project-api@sha256:" + "a".repeat(64),
      web: "ghcr.io/example/project-web@sha256:" + "b".repeat(64),
    },
  };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const { pathname, hostname } = new URL(url);
    const demo = hostname === "example.github.io";
    assert.equal(options.redirect, "error");
    if (demo) assert(pathname.startsWith("/project/"));
    const route = pathname.replace(/^\/project\//, "/");
    calls.push([demo, route]);
    if (fixture.fault && route === fixture.fault.route) return fixture.fault.respond();
    if (route === "/api/v1/health")
      return Response.json({ mode: "team", version, status: "ok" });
    if (route.startsWith("/api/")) return new Response("", { status: demo ? 404 : 401 });
    if (route.startsWith("/agent/")) {
      const file = route
        .replace("/agent/coflow/", "skills/coflow/")
        .replace("/agent/openapi.yaml", "docs/openapi.yaml")
        .replace("/agent/install-cli.sh", "scripts/install-cli.sh");
      return new Response(files[file]);
    }
    return new Response("<html>CoFlow</html>");
  });
  return fixture;
}

test("anonymous checks use the pinned source for both sites and redact private draft values", async (t) => {
  const ctx = fixture(t);
  const proof = await verifySites(ctx);
  assert.equal(proof.http_checks, 59);
  assert.equal(proof.http_checks, ctx.calls.length);
  assert.equal(proof.browser_checks, 0);
  assert.equal(proof.asset_count, 5);
  assert(ctx.calls.some(([demo, route]) => demo && route === "/docs/"));
  assert(ctx.calls.some(([demo, route]) => !demo && route === "/docs"));
  ctx.completed.verify = { ...proof, checked_at: "2026-01-01T18:00:00Z" };
  const text = verificationDraft(ctx);
  assert.match(text, /^## 1\.2\.3 .*2026-01-02/);
  assert.match(text, /example\/project\/actions\/runs\/10/);
  assert.match(text, /59 项 HTTP/);
  assert.doesNotMatch(text, /private|sensitive|浏览器|备份解码|临时安装|\/runs\/null/);
  ctx.completed.cli.installed_version = ctx.version;
  ctx.completed.cli.installed_platform = "linux-amd64";
  ctx.completed.server.backup_decode_verified = true;
  const enriched = verificationDraft(ctx);
  assert.match(enriched, /linux-amd64 临时安装/);
  assert.match(enriched, /备份解码通过/);
  assert.throws(() => verificationDraft({ ...ctx, full: true }), /proof/);
  ctx.images.web += "private";
  assert.throws(() => verificationDraft(ctx), /image/);
  ctx.completed.ci.head_sha = "1".repeat(40);
  assert.throws(() => verificationDraft(ctx), /identity/);
});

test("invalid targets, stale assets, API leaks and stale health cannot pass", async (t) => {
  const ctx = fixture(t);
  const error = /HTTP verification failed/;
  await assert.rejects(
    verifySites({
      ...ctx,
      config: { ...ctx.config, pages_url: "https://private.example.test/" },
    }),
    /Invalid team/,
  );
  assert.equal(ctx.calls.length, 0);
  for (const [route, respond] of [
    ["/api/v1/meta", () => new Response("Should not be readable")],
    ["/api/v1/health", () => Response.json({ mode: "team", status: "ok", version: "1.0.0" })],
    ["/agent/coflow/references/guide.md", () => new Response("# Guide")],
    [
      "/docs/",
      () => {
        throw Error("sensitive");
      },
    ],
  ]) {
    ctx.fault = { route, respond };
    await assert.rejects(
      verifySites(ctx),
      (e) => error.test(e.message) && !e.message.includes("sensitive"),
    );
  }
  const invalid = { ...ctx.config, playwright_path: "relative.cjs" };
  assert.doesNotThrow(() => prepareVerification(invalid, ctx.repository, false));
  assert.throws(() => prepareVerification(invalid, ctx.repository, true), /Playwright/);
  assert.throws(() => prepareVerification(ctx.config, "wrong/project", false), /Invalid team/);
});

const beacon = "https://static.cloudflareinsights.com/beacon.min.js/v" + "a".repeat(45);
const edge = { server: "cloudflare", "cf-ray": "synthetic" };

// Use a local driver module and exercise the actual route guard without networking.
function browserFixture(t) {
  const ctx = fixture(t);
  ctx.full = true;
  const file = join(ctx.root, "driver.cjs");
  ctx.config.playwright_path = file;
  writeFileSync(file, "module.exports = {};\n");
  const browser = {
    scenario: {},
    newPage() {
      const s = this.scenario;
      const loc = {
        first: () => loc, filter: () => loc, locator: () => loc,
        waitFor() {}, fill() {}, click() {},
        innerText: () => s.text ?? "CLI v1.2.3 · Skill v2.0.1",
      };
      return {
        keyboard: { press() {} }, setDefaultTimeout() {}, close() {},
        mainFrame() { return this; },
        locator(selector) {
          if (new URL(this.href).pathname !== s.module) return loc;
          const page = this;
          let text;
          return {
            ...loc,
            first() { return this; },
            filter(options) { text = options.hasText; return this; },
            waitFor({ state }) {
              if (state !== "visible" || (s.width && s.width !== page.width)) return;
              // A wrong route can render the shell, title and a loading container.
              if (s.missing === selector || (s.emptyNotice && text && !text.test("")))
                throw Error("sensitive page content");
            },
          };
        },
        url() {
          if (new URL(this.href).pathname === s.module && (!s.width || s.width === this.width))
            return s.redirect ?? this.href;
          return this.href;
        },
        on(name, callback) { this[name] = callback; },
        route(pattern, callback) { this.guard = callback; },
        setViewportSize({ width }) { this.width = width; },
        waitForFunction() {
          if (s.overflow === this.width) throw Error("sensitive page content");
        },
        evaluate(fn, src) {
          const script = {
            getAttribute: (key) => key === "src" ? s.markerSrc ?? s.url ?? beacon : null,
            integrity: s.integrity ?? "sha512-" + "a".repeat(86) + "==",
          };
          const document = {
            querySelectorAll: (selector) =>
              s.missingMarker && selector.includes("[data-cf-beacon]") ? [] : [script],
          };
          return runInNewContext("(" + fn.toString() + ")(src)", { document, src });
        },
        async goto(url) {
          this.href = url;
          if (s.navigation) throw Error("sensitive response from " + url);
          if (s.pageError) this.pageerror(Error("sensitive exception"));
          await this.guard({
            request: () => ({ url: () => url, method: () => "GET" }),
            continue() { s.navigations = (s.navigations ?? 0) + 1; },
            abort() { throw Error("same-origin page blocked"); },
          });
          const demo = url.startsWith(ctx.config.pages_url);
          if (demo === Boolean(s.demo)) {
            for (let i = 0; i < (s.count ?? 1); i++) {
              await this.guard({
                request: () => ({
                  url: () => s.url ?? beacon,
                  method: () => s.method ?? "GET",
                  resourceType: () => s.type ?? "script",
                  frame: () => s.iframe ? {} : this.mainFrame(),
                }),
                continue() { s.sent = true; },
                abort() { s.aborted = (s.aborted ?? 0) + 1; },
              });
            }
          }
          return { status: () => 200, headers: () => s.headers ?? edge };
        },
      };
    },
    async close() { this.scenario.closed = true; },
  };
  createRequire(import.meta.url)(file).chromium = {
    executablePath: () => process.execPath,
    launch: () => browser,
  };
  prepareVerification(ctx.config, ctx.repository, true);
  return { ctx, browser };
}

test("verified team beacons are aborted and counted separately from browser checks", async (t) => {
  const { ctx, browser } = browserFixture(t);
  ctx.completed.verify = await verifySites(ctx);
  assert.equal(ctx.completed.verify.browser_checks, 48);
  assert.equal(ctx.completed.verify.blocked_cloudflare_beacons, 12);
  assert.equal(browser.scenario.navigations, 24);
  assert.equal(browser.scenario.aborted, 12);
  assert.ok(!browser.scenario.sent);
  assert.equal(browser.scenario.closed, true);
  assert.match(verificationDraft(ctx), /48 项桌面/);
  assert.doesNotMatch(JSON.stringify(ctx.completed.verify), /cloudflareinsights|synthetic|private/);
  browser.scenario = { count: 0 };
  assert.equal((await verifySites(ctx)).blocked_cloudflare_beacons, 0);
});

test("unexpected requests are blocked and fail the correct site without leaking URLs", async (t) => {
  const { ctx, browser } = browserFixture(t);
  for (const scenario of [
    { demo: true, url: ctx.config.pages_url + "api/v1/meta", reason: "demo API request" },
    { demo: true },
    { missingMarker: true },
    { markerSrc: beacon.replace(/a$/, "b") },
    { integrity: "invalid" },
    { headers: { server: "cloudflare" } },
    { headers: { "cf-ray": "synthetic" } },
    { count: 2 },
    { iframe: true },
    { method: "POST", reason: "non-read request" },
    { method: "POST", url: ctx.config.server.service_url + "/docs", reason: "non-read request" },
    { method: "HEAD" },
    { type: "fetch" },
    { url: beacon + "?sensitive=1" },
    { url: beacon + "#sensitive" },
    { url: beacon + "a" },
    { url: beacon.replace("https:", "http:") },
    { url: beacon.replace("//", "//sensitive@") },
    { url: beacon.replace(".com/", ".com.example.test/") },
  ]) {
    browser.scenario = scenario;
    await assert.rejects(verifySites(ctx), (e) => {
      assert.match(e.message, scenario.demo ? /failed at Pages \/docs/ : /failed at team \/docs/);
      assert.doesNotMatch(e.message, /private|sensitive|https?:|cloudflareinsights/);
      assert.ok(e.message.includes(scenario.reason ?? "cross-origin request"));
      return true;
    });
    assert.equal(scenario.aborted, scenario.count ?? 1);
    assert.ok(!scenario.sent);
    assert.equal(scenario.closed, true);
  }
});

test("anonymous verification exposes only the failing route and safe reason", async (t) => {
  const { ctx, browser } = browserFixture(t);
  for (const [scenario, reason, route = "docs"] of [
    [{ navigation: true }, "navigation"],
    [{ pageError: true }, "page error"],
    [{ overflow: 390 }, "layout 390px"],
    [{ text: "Skill v0.0.1 sensitive" }, "Skill version"],
    [{ text: "CLI v0.0.1 · Skill v2.0.1 sensitive" }, "CLI version", "cli"],
    [{ url: "https://sensitive.example.test/script" }, "cross-origin request"],
  ]) {
    browser.scenario = scenario;
    await assert.rejects(verifySites(ctx), {
      message: `Anonymous browser verification failed at team /${route} (${reason}).`,
    });
  }
});

test("Pages needs visible module content at both widths and the team site stays anonymous", async (t) => {
  const { ctx, browser } = browserFixture(t);
  for (const [module, missing, width, reason] of [
    ["/project/assistant/", ".ai-full-layout .ai-composer textarea", 390, "Pages /assistant"],
    ["/project/settings/", ".team-settings-content .settings-panel .management-row", 1360, "Pages /settings"],
    ["/project/credentials/", ".credentials-content a.report-text-link", 390, "Pages /credentials"],
    ["/project/milestone/", ".page-heading:has(#ms-header-actions) + p", 1360, "Pages /milestone"],
    ["/project/milestone/", undefined, 390, "Pages /milestone"],
    ["/milestone", ".account-card", 1360, "team /milestone"],
  ]) {
    browser.scenario = { module, missing, width, emptyNotice: !missing, count: 0 };
    await assert.rejects(verifySites(ctx), {
      message: `Anonymous browser verification failed at ${reason} (page content).`,
    });
  }
});

test("Pages must remain on the requested repository and route after hydration", async (t) => {
  const { ctx, browser } = browserFixture(t);
  const module = "/project/assistant/";
  for (const redirect of [
    "https://example.github.io/project/?sensitive",
    "https://example.github.io/other/assistant/",
    "https://another.example.test/project/assistant/",
  ]) {
    browser.scenario = { module, redirect, width: 390, count: 0 };
    await assert.rejects(verifySites(ctx), {
      message: "Anonymous browser verification failed at Pages /assistant (route).",
    });
  }
  browser.scenario = { module, redirect: ctx.config.pages_url + "assistant?filters=1", count: 0 };
  assert.equal((await verifySites(ctx)).browser_checks, 48);
});
