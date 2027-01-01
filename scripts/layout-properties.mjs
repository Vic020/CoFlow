// Optional offline browser check. Build the regular Web app first (--webpack).
// NODE_PATH=<existing Playwright node_modules> node scripts/layout-properties.mjs [apps/web/.next]
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const build = resolve(process.argv[2] || "apps/web/.next");
const origin = "https://coflow.invalid";
const id = (n) => n.toString(16).padStart(32, "0");
const stamp = new Date().toISOString();

function fixtures(locale) {
  const team = { id: id(1), name: "Test", role: "admin" };
  const user = { id: id(2), name: "QA", email: "qa@example.invalid", role: "admin" };
  const project = { id: id(3), name: "Test project", domains: [], status: "active" };
  const common = { project_id: project.id, created_at: stamp, updated_at: stamp, domains: [], links: [] };
  const report = { ...common, id: id(4), author_id: user.id, title: "Test", body: "Test", comments: [], agent: "QA", status: "progress" };
  const column = { id: "done", name: "已完成", done: true, archived: false, revision: 1, task_count: 1 };
  const task = { ...common, id: id(5), title: "Task", body: "", creator_id: user.id, priority: "medium", completed_at: stamp,
    column_id: column.id, revision: 1, report_ids: [], comments: [], events: [] };
  const config = { id: id(6), name: "QA", scope: "personal", model: "offline", revision: 1, verified_at: stamp };
  const conversation = { id: id(7), title: "Notes", config_id: config.id, updated_at: stamp, revision: 1,
    turns: [{ request_id: id(8), user: "Test", reply: "OK", actions: [], links: [] }] };
  const step = { source_kind: "context", source_id: id(9), title: "Test notes · " + "文档".repeat(26),
    state: "failed", error: "模型响应超时，请稍后重试", results: [], conversation_id: conversation.id };
  const run = { id: id(10), kind: "context", organize: true, status: "failed", started_at: stamp, updated_at: stamp, steps: [step] };
  return {
    "/auth/status": { mode: "team", initialized: true },
    "/auth/me": { timezone: "UTC", preferences: { locale }, user, teams: [team], current_team: team.id, role: team.role },
    "/meta": { mode: "team", timezone: "UTC", team, role: team.role, current_user: user.id, members: [user], projects: [project], domains: [], catalog: [] },
    "/reports": { items: [report] },
    "/reads": { items: {} },
    "/todo-board": { columns: [column], default_done_id: column.id, revision: 1 },
    "/todos": { items: [task] },
    ["/todos/" + task.id]: task,
    "/assistant/configs": { configured: true, selected_config_id: config.id, items: [config] },
    "/assistant/runs": { items: [run] },
    "/assistant/conversations": { items: [conversation] },
    ["/assistant/conversations/" + conversation.id]: conversation,
    ["/assistant/conversations/" + conversation.id + "/share"]: { id: id(11) },
  };
}

// Serve only local prerendered pages, bundled assets and in-memory API fixtures.
async function offline(page, locale) {
  const api = fixtures(locale);
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || route.request().method() !== "GET") return route.abort();
    const p = url.pathname;
    if (p.startsWith("/api/v1/")) return route.fulfill({ json: api[p.slice(7)] ?? { items: [] } });
    if (p.startsWith("/_next/static/")) return route.fulfill({ path: build + p.slice(6) });
    if (["/", "/assistant", "/todo"].includes(p) && route.request().isNavigationRequest())
      return route.fulfill({ path: build + "/server/app" + (p === "/" ? "/index" : p) + ".html" });
    return route.abort();
  });
}

async function fits(locator) {
  await locator.waitFor();
  const issues = await locator.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return { clipped: rect.left < -1 || rect.right > innerWidth + 1,
      overflow: node.scrollWidth > node.clientWidth + 1, collapsed: rect.height <= 0 };
  });
  assert.deepEqual(issues, { clipped: false, overflow: false, collapsed: false }, String(locator));
}

async function check(page, locale, width) {
  const mobile = width <= 760;
  // 0.8.4: one date control, one focus outline, keyboard-operable menu.
  await page.goto(origin + "/?filters=1");
  await page.locator(".report-row").first().waitFor();
  if (mobile) await page.locator(".mobile-filter-bar button").first().click();
  const date = page.locator(mobile ? ".mobile-filter-fields" : ".desktop-filters")
    .getByRole("combobox", { name: locale === "en" ? "Date" : "日期", exact: true });
  await fits(date);
  await date.click();
  await fits(page.locator(".choice-popup"));
  await page.keyboard.press("Escape");
  await page.locator(".choice-popup").waitFor({ state: "hidden" });
  await date.and(page.locator(":focus")).waitFor();
  assert.deepEqual(await date.evaluate((e) => [e, e.parentElement].map((el) => {
    const css = getComputedStyle(el);
    return [parseFloat(css.borderTopWidth) > 0, css.outlineStyle !== "none"];
  })), [[true, true], [false, false]]);

  // 0.8.1: completed badge contains the check and text, not a bare label.
  await page.goto(origin + "/todo?todo=" + id(5));
  const badge = page.locator(".todo-detail-status > span[data-done=true]");
  await fits(badge);
  assert.ok(await badge.evaluate((el) => {
    const icon = el.querySelector("svg").getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return el.innerText.trim() && r.left < icon.left && icon.right < r.right &&
      icon.top > r.top && icon.bottom < r.bottom && getComputedStyle(el).backgroundColor !== "rgba(0, 0, 0, 0)";
  }));

  // 0.5.2 / 0.9.2: task icon, label and count stay separate even with a failed run.
  await page.goto(origin + "/assistant");
  const toggle = page.locator(".ai-sidebar-navigation button:first-child:visible, .ai-operations-toggle:visible").first();
  await toggle.locator(".ai-operation-count").waitFor();
  await fits(toggle);
  assert.ok(await toggle.evaluate((el) => {
    const icon = el.querySelector("svg").getBoundingClientRect();
    const count = el.querySelector(".ai-operation-count").getBoundingClientRect();
    const span = el.querySelector(".ai-operations-label");
    const range = document.createRange();
    range.selectNodeContents(span || [...el.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim()));
    // Narrow toolbars intentionally keep the label available to screen readers only.
    const label = span ? span.getBoundingClientRect() : range.getBoundingClientRect();
    const clipped = span && label.width === 1 && getComputedStyle(span).clipPath !== "none";
    return icon.right <= count.left && (clipped || (label.width > 1 && icon.right <= label.left && label.right <= count.left));
  }));
  await toggle.click();
  const operation = page.locator(".ai-operations:visible .ai-operation").first();
  await operation.waitFor();
  if (!(await operation.evaluate((el) => el.open))) await operation.locator("summary").first().click();
  const failed = operation.locator("li[data-state=failed]");
  await fits(failed);
  await fits(failed.locator(".operation-reason"));
  await fits(failed.locator(".operation-step-actions"));
  await failed.locator(".operation-step-actions button:not(.operation-copy)").click();

  // 0.7.0: share stays within the viewport and Escape restores keyboard focus.
  const trigger = page.locator(".ai-share-trigger:visible").first();
  await trigger.click();
  const dialog = page.locator(".ai-share-dialog");
  await fits(dialog);
  assert.ok(await dialog.evaluate((el) => el.getBoundingClientRect().top >= 0 && el.getBoundingClientRect().bottom <= innerHeight));
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await page.locator(".ai-share-trigger:focus").waitFor();
}

const browser = await chromium.launch({ args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"] });
try {
  for (const locale of ["en", "zh-CN"]) for (const width of [320, 390, 768, 1259]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, locale, serviceWorkers: "block", reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.setDefaultTimeout(5000);
    await offline(page, locale);
    await check(page, locale, width);
    assert.deepEqual(errors, []);
    await page.close();
    console.log("PASS", locale, width);
  }
} finally {
  await browser.close();
}
