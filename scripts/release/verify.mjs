import { accessSync, constants } from "node:fs";
import { createRequire } from "node:module";
import { isAbsolute } from "node:path";
import { assertRun, command, parseJSON, sourceVersion } from "./core.mjs";

// Anonymous route checks only. Keep selectors paired with their public URLs.
const routes = {
  docs: ".docs-skill",
  cli: ".cli-guide",
  "": ".report-content",
  todo: ".todo-lane",
  calendar: ".calendar-grid",
  inbox: ".personal-inbox",
  context: ".knowledge-workspace,.context-workspace",
  statistics: ".statistics-metrics",
  assistant: ".ai-full-layout .ai-composer textarea",
  credentials: ".credentials-content a.report-text-link",
  settings: ".team-settings-content .settings-panel .management-row",
  // The offline demo shows a team-only notice instead of a real milestone board.
  milestone: ".page-heading:has(#ms-header-actions) + p",
};
const protectedPaths = [
  "meta",
  "milestones",
  "milestones/options",
  "milestones/links",
  "cli/requests/00000000000000000000000000000001",
  "assistant/runs",
  "assistant/context-plan?mode=incremental",
  "notifications",
  "activity",
  "activity/follows",
  "assistant/activity-digest",
  "assistant/activity-digest?progress=1",
];
const widths = [1360, 390];
const positive = (x) => Number.isSafeInteger(x) && x > 0;

function sites(config, repository) {
  try {
    const server = new URL(config.server.service_url);
    const demo = new URL(config.pages_url);
    const [owner, project] = repository.toLowerCase().split("/");
    const expectedPath = project === demo.hostname ? "" : "/" + project;
    if (
      server.origin !== demo.origin &&
      demo.hostname === owner + ".github.io" &&
      demo.pathname.toLowerCase().replace(/\/$/, "") === expectedPath &&
      !demo.port &&
      [server, demo].every(
        (u) => u.protocol === "https:" && !u.username && !u.password && !u.search && !u.hash,
      )
    ) {
      return [server, demo].map((u, i) => ({
        demo: Boolean(i),
        label: i ? "Pages" : "team",
        base: u.href.replace(/\/$/, ""),
        route: (name) => "/" + name + (i && name ? "/" : ""),
      }));
    }
  } catch {
    /* Never log private connection settings. */
  }
  throw Error("Invalid team or Pages verification target.");
}

function downloads(root, sha) {
  const git = (...args) => command("git", args, { cwd: root });
  const skills = git("ls-tree", "-rz", "--name-only", sha, "skills/coflow/")
    .split("\0")
    .filter(Boolean);
  const files = new Map([
    ["/agent/install-cli.sh", "scripts/install-cli.sh"],
    ["/agent/openapi.yaml", "docs/openapi.yaml"],
  ]);
  for (const file of skills) {
    if (!/^skills\/coflow\/(?:SKILL\.md|manifest\.json|references\/[\w.-]+\.md)$/.test(file))
      throw Error("Unexpected Skill download path in release.");
    files.set("/agent/" + file.slice("skills/".length), file);
  }
  const assets = new Map(
    [...files].map(([url, path]) => [url, Buffer.from(git("show", sha + ":" + path))]),
  );
  if (!assets.has("/agent/coflow/SKILL.md") || !assets.has("/agent/coflow/manifest.json"))
    throw Error("Missing pinned Skill files.");
  return assets;
}

async function httpChecks(targets, assets, version) {
  const checks = [];
  for (const site of targets) {
    const add = (path, status, verify) =>
      checks.push(async () => {
        try {
          const response = await fetch(site.base + path, {
            redirect: "error",
            signal: AbortSignal.timeout(20000),
          });
          const bytes = Buffer.from(await response.arrayBuffer());
          if (response.status === status && (!verify || verify(bytes))) return;
        } catch {
          /* Response bodies and URLs stay private. */
        }
        throw Error(`HTTP verification failed for ${site.label} ${path} (expected ${status}).`);
      });
    if (!site.demo)
      add("/api/v1/health", 200, (bytes) => {
        const health = parseJSON(bytes.toString());
        return health.version === version && health.mode === "team" && health.status === "ok";
      });
    for (const route of Object.keys(routes)) add(site.route(route), 200, (b) => b.length > 0);
    for (const path of protectedPaths) add("/api/v1/" + path, site.demo ? 404 : 401);
    for (const [path, expected] of assets)
      add(path + "?verify=" + version, 200, (b) => b.equals(expected));
  }
  // Bound traffic on the team instance and drain in-flight checks before returning.
  for (let i = 0; i < checks.length; i += 4) {
    const batch = await Promise.allSettled(checks.slice(i, i + 4).map((check) => check()));
    const error = batch.find((result) => result.status === "rejected");
    if (error) throw error.reason;
  }
  return checks.length;
}

function chromiumFor(config) {
  try {
    const path = config.playwright_path;
    if (path === undefined || isAbsolute(path)) {
      const { chromium } = createRequire(import.meta.url)(path ?? "playwright");
      accessSync(chromium.executablePath(), constants.X_OK);
      return chromium;
    }
  } catch {
    /* Never expose local paths. */
  }
  throw Error(
    "Full verification requires local Playwright and Chromium. Check playwright_path.",
  );
}

export function playwrightReady(config) {
  chromiumFor(config);
}

export function prepareVerification(config, repository, full) {
  sites(config, repository);
  if (full) playwrightReady(config);
}

async function exerciseDemo(page, route) {
  if (!route) {
    await page.locator(".report-content").first().click();
    await page.locator(".detail-dialog .report-reader .report-prose").first().waitFor();
    await page.keyboard.press("Escape");
    await page.locator(".detail-dialog").waitFor({ state: "hidden" });
    await page.keyboard.press("Control+k");
    await page.locator(".switch-dialog [role=combobox]").fill("Todo");
    await page.locator(".switch-dialog [role=option]").first().waitFor();
    await page.keyboard.press("Enter");
    await page.locator(".todo-lane").first().waitFor();
  }
  if (route === "calendar") {
    await page.setViewportSize({ width: 897, height: 974 });
    await page.locator(".calendar-more-trigger").click();
    await page.locator(".calendar-more .calendar-archived").waitFor();
    await page.keyboard.press("Escape");
    await page.locator(".calendar-more").waitFor({ state: "hidden" });
  }
}

// Only classify a blocked script as an edge-injected beacon when the navigation
// and its document agree. Never load it or retain the URL or analytics settings.
async function cloudflareBeacon(page, response, src) {
  const headers = response.headers();
  if (headers.server !== "cloudflare" || !headers["cf-ray"]) return false;
  return page.evaluate((url) => {
    const scripts = document.querySelectorAll("script[src][data-cf-beacon][integrity]");
    return (
      scripts.length === 1 &&
      scripts[0].getAttribute("src") === url &&
      /^sha(?:256|384|512)-[A-Za-z0-9+/]+={0,2}$/.test(scripts[0].integrity)
    );
  }, src);
}

async function browserChecks(config, targets, version, skill) {
  const chromium = chromiumFor(config);
  let browser,
    step = "Chromium startup",
    phase = "launch",
    violation,
    checks = 0,
    beacons = 0;
  // Keep the first failure even if an aborted request causes a later timeout.
  const fail = (reason) => {
    violation ??= `${step} (${reason})`;
  };
  try {
    browser = await chromium.launch({ headless: true });
    for (const site of targets) {
      step = site.label;
      phase = "browser setup";
      const page = await browser.newPage({ reducedMotion: "reduce", serviceWorkers: "block" });
      page.setDefaultTimeout(15000);
      page.on("pageerror", () => fail("page error"));
      const origin = new URL(site.base).origin;
      let beacon;
      // All off-site requests are aborted, even the single candidate per document.
      await page.route("**/*", (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (!["GET", "HEAD"].includes(request.method())) {
          fail("non-read request");
        } else if (url.origin !== origin) {
          if (
            !site.demo &&
            phase === "navigation" &&
            !beacon &&
            request.method() === "GET" &&
            /^https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js\/v[0-9a-f]{45}$/.test(request.url()) &&
            request.resourceType() === "script" &&
            request.frame() === page.mainFrame()
          ) {
            beacon = request.url();
          } else {
            fail("cross-origin request");
          }
        } else if (site.demo && /\/api\//.test(url.pathname)) {
          fail("demo API request");
        } else {
          return route.continue();
        }
        return route.abort();
      });
      for (const [route, selector] of Object.entries(routes)) {
        step = site.label + " /" + route;
        phase = "viewport";
        await page.setViewportSize({ width: 1360, height: 900 });
        const url =
          site.base +
          site.route(route) +
          (route === "calendar" ? "?mode=schedule&view=month" : "");
        phase = "navigation";
        const response = await page.goto(url, {
          waitUntil: "domcontentloaded",
          timeout: 45000,
        });
        if (violation || response?.status() !== 200) throw Error();
        if (beacon) {
          phase = "cross-origin request";
          if (!(await cloudflareBeacon(page, response, beacon))) throw Error();
          beacons++;
          beacon = undefined;
        }
        const docs = route === "cli" || route === "docs";
        const target = new URL(url);
        const content = page.locator(site.demo || docs ? selector : ".account-card");
        const expected = site.demo && route === "milestone"
          ? content.filter({ hasText: /\S/ }).first()
          : content.first();
        async function checkContent() {
          phase = "page content";
          await expected.waitFor({ state: "visible" });
          // Demo filters can update the query after hydration. The module and
          // the repository's Pages base path must stay on the intended route.
          phase = "route";
          const actual = new URL(page.url());
          if (
            actual.origin !== target.origin ||
            actual.pathname.replace(/\/$/, "") !== target.pathname.replace(/\/$/, "")
          ) throw Error();
        }
        await checkContent();
        if (docs) {
          phase = "Skill version";
          const text = await page
            .locator(route === "cli" ? ".cli-guide .docs-intro" : ".docs-skill-heading")
            .innerText();
          const versions = text.match(/\bv\d+\.\d+\.\d+\b/g) ?? [];
          if (!versions.includes("v" + skill)) throw Error();
          if (route === "cli") {
            phase = "CLI version";
            if (!versions.includes("v" + version)) throw Error();
            phase = "CLI update controls";
            for (const command of ["coflow update apply", "coflow update check --json"]) {
              await page
                .locator(".cli-install-command")
                .filter({ hasText: command })
                .locator("button")
                .waitFor();
            }
          }
        }
        for (const width of widths) {
          phase = `layout ${width}px`;
          await page.setViewportSize({ width, height: 890 });
          await page.waitForFunction(
            () =>
              document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
          );
          await checkContent();
          checks++;
        }
        if (site.demo) {
          phase = "demo interaction";
          await exerciseDemo(page, route);
        }
        if (violation) throw Error();
      }
      phase = "browser cleanup";
      await page.close();
      if (violation) throw Error();
    }
    return { browser_checks: checks, blocked_cloudflare_beacons: beacons };
  } catch {
    fail(phase);
    throw Error("Anonymous browser verification failed at " + violation + ".");
  } finally {
    await browser?.close().catch(() => {});
  }
}

function assertDeployment({ sha, version, repository, completed }) {
  if (
    typeof sha !== "string" ||
    typeof version !== "string" ||
    typeof repository !== "string" ||
    !/^[0-9a-f]{40}$/.test(sha) ||
    !/^[\w.-]+\/[\w.-]+$/.test(repository)
  )
    throw Error("Invalid pinned verification source.");
  sourceVersion(version);
  const receipt = completed.server;
  if (receipt?.verified !== true || receipt.sha !== sha || receipt.version !== version)
    throw Error("Missing pinned server verification.");
  assertWorkflow(completed.pages, sha, "pages");
}

function assertWorkflow(run, sha, name) {
  if (run?.status !== "completed" || run.conclusion !== "success" || !positive(run.id))
    throw Error("Missing successful " + name + " workflow.");
  assertRun(run, sha, {
    event: name === "ci" ? "push" : "workflow_dispatch",
    workflow: name + ".yml",
  });
}

export async function verifySites(context) {
  assertDeployment(context);
  const { root, config, sha, version, repository, full } = context;
  const targets = sites(config, repository);
  const assets = downloads(root, sha);
  const skill = sourceVersion(
    parseJSON(assets.get("/agent/coflow/manifest.json").toString()).version,
  );
  const http_checks = await httpChecks(targets, assets, version);
  const browser = full ? await browserChecks(config, targets, version, skill) : { browser_checks: 0 };
  return {
    verified: true,
    sha,
    version,
    http_checks,
    ...browser,
    asset_count: assets.size,
    checked_at: new Date().toISOString(),
  };
}

// Render only explicit public values. Never interpolate hook text, remote URLs, or logs.
export function verificationDraft(context) {
  assertDeployment(context);
  const { sha, version, repository, completed, images, full } = context;
  const { cli, verify } = completed;
  assertWorkflow(completed.ci, sha, "ci");
  assertWorkflow(completed.images, sha, "images");
  if (
    completed.release?.tag_name !== "v" + version ||
    completed.release.draft ||
    completed.release.prerelease ||
    cli?.verified !== true ||
    cli.head_sha !== sha ||
    !Array.isArray(cli.assets) ||
    cli.assets.length !== 4 ||
    verify?.verified !== true ||
    verify.sha !== sha ||
    verify.version !== version ||
    !positive(verify.asset_count) ||
    !positive(verify.http_checks) ||
    verify.http_checks !==
      1 + 2 * (Object.keys(routes).length + protectedPaths.length + verify.asset_count) ||
    (full && verify.browser_checks !== widths.length * Object.keys(routes).length * 2)
  )
    throw Error("Missing or mismatched release, CLI or site proof.");
  const backup = completed.server.backup_decode_verified === true ? "正式站备份解码通过。" : "";
  const install =
    ["linux-amd64", "macos-arm64"].includes(cli.installed_platform) &&
    cli.installed_version === version
      ? `在 ${cli.installed_platform} 临时安装并核对版本。`
      : "";
  const date = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(
    new Date(verify.checked_at),
  );
  const base = "https://github.com/" + repository;
  const run = (title, id) => `[${title}](${base}/actions/runs/${id})`;
  const digestRows = ["api", "web"].map((name) => {
    const ref = images?.[name];
    const prefix = `ghcr.io/${repository.toLowerCase()}-${name}@sha256:`;
    if (
      typeof ref !== "string" ||
      !ref.startsWith(prefix) ||
      !/^[0-9a-f]{64}$/.test(ref.slice(prefix.length))
    )
      throw Error("Invalid public image reference.");
    return `| ${name.toUpperCase()} | \`${ref}\` |`;
  });
  return `## ${version} 发布验收（${date}）

[Release v${version}](${base}/releases/tag/v${version}) 对应源码 [\`${sha}\`](${base}/commit/${sha})。${run("主分支 CI", completed.ci.id)} 通过。

| 范围 | 验收结果 |
| --- | --- |
| ${positive(cli.id) ? run("CLI", cli.id) : "CLI"} | Linux x64 和 macOS arm64 共四份附件下载及校验通过。${install} |
| ${run("镜像", completed.images.id)} | 核对 API、Web 的 Linux amd64 平台及摘要。 |
| 团队实例与 ${run("Pages", completed.pages.id)} | ${backup}正式站健康版本一致。${verify.http_checks} 项 HTTP 检查通过。两站各 ${verify.asset_count} 份下载文件与发布源码一致，团队接口拒绝匿名访问，演示站无对应 API。 |
${full ? `| 浏览器 | 两站共 ${verify.browser_checks} 项桌面与窄屏检查通过，涵盖匿名入口、公开文档、演示简报阅读、快速切换和日历筛选。 |\n` : ""}
| 镜像 | 部署引用 |
| --- | --- |
${digestRows.join("\n")}

`;
}
