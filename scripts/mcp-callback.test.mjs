import test from "node:test";
import assert from "node:assert/strict";
import { GET as callback } from "../apps/web/app/api/v1/assistant/mcp/oauth/callback/route.ts";

const path = "/api/v1/assistant/mcp/oauth/callback";
const request = {
  method: "GET",
  url: "http://localhost" + path + "?code=test-code&state=qa%2B1&iss=https%3A%2F%2Fid.example.test",
  cookies: new Map([["coflow_session", { value: "session-for-test" }], ["other", { value: "extra" }]]),
};

test("Next MCP callback forwards only the session and returns a clean same-origin result", async (t) => {
  const upstream = t.mock.method(globalThis, "fetch", async () =>
    new Response(null, {
      status: 303,
      headers: { location: "/assistant?mcp_oauth=connected&code=test-code" },
    }),
  );
  const res = await callback(request);
  const [url, init] = upstream.mock.calls[0].arguments;
  assert.equal(url.pathname + url.search, request.url.slice("http://localhost".length));
  assert.equal(init.redirect, "manual");
  assert.equal(init.cache, "no-store");
  assert.deepEqual(init.headers, { cookie: "coflow_session=session-for-test" });
  assert.equal(res.headers.get("Referrer-Policy"), "no-referrer");
  assert.match(res.headers.get("Cache-Control"), /no-store/);
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("location"), "/assistant?mcp_oauth=connected");
});

test("MCP callback failures hide the upstream URL and never redirect to a third party", async (t) => {
  const upstream = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("upstream failed " + request.url);
  });
  const logging = t.mock.method(console, "error", () => {});
  for (const location of [null, "https://other.example.test/?state=qa"]) {
    if (location) upstream.mock.mockImplementation(() => Response.redirect(location, 303));
    const res = await callback(request);
    assert.equal(res.headers.get("location"), "/assistant?mcp_oauth=failed");
  }
  assert.equal(upstream.mock.callCount(), 2);
  assert.equal(logging.mock.callCount(), 0);
});
