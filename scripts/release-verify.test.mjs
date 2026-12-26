import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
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

// A fake Chromium driver allows the full check to run completely offline in CI.
test("full checks use isolated browser contexts and block any demo API before requesting it", async (t) => {
  const ctx = fixture(t);
  ctx.full = true;
  const file = join(ctx.root, "driver.cjs");
  ctx.config.playwright_path = file;
  writeFileSync(
    file,
    `
const loc={first:()=>loc,filter:()=>loc,locator:()=>loc,waitFor(){},fill(){},click(){},innerText:()=>"CLI v1.2.3 · Skill v2.0.1"};
const driver=module.exports={chromium:{executablePath:()=>process.execPath,launch:()=>({
  newPage:()=>({
    keyboard:{press(){}},setDefaultTimeout(){},on(){},setViewportSize(){},waitForFunction(){},
    route(pattern,fn){this.guard=fn;},locator:()=>loc,close(){},
    async goto(url){
      const path=driver.leak && url.startsWith("https://example.github.io") ? url+"api/v1/meta" : url;
      await this.guard({request:()=>({url:()=>path,method:()=>"GET"}),continue(){},abort(){driver.aborted=true;}});
      return {status:()=>200};
    },
  }),
  close:async()=>{driver.closed=true;},
})}};`,
  );
  const driver = createRequire(import.meta.url)(file);
  prepareVerification(ctx.config, ctx.repository, true);
  ctx.completed.verify = await verifySites(ctx);
  assert.equal(ctx.completed.verify.browser_checks, 48);
  assert.match(verificationDraft(ctx), /48 项桌面/);
  assert.equal(driver.closed, true);
  driver.closed = false;
  driver.leak = true;
  await assert.rejects(verifySites(ctx), /browser verification failed at Pages/);
  assert.equal(driver.aborted, true);
  assert.equal(driver.closed, true);
});
