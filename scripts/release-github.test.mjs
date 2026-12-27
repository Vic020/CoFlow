import test from "node:test";
import assert from "node:assert/strict";
import { githubClient } from "./release/github.mjs";
import { workflow } from "./release/core.mjs";
import { safeFailure } from "./release/pipeline.mjs";
import { issueFor } from "./release/progress.mjs";

const repository = "example/project";
const endpoint = "repos/" + repository + "/actions/runs/42";
const query = ["api", endpoint];
const privateText = "private-example-data";

function simulation(...results) {
  const calls = [],
    delays = [],
    retries = [];
  const gh = githubClient({
    repository,
    execute(bin, args, options) {
      assert.equal(bin, "gh");
      calls.push(args);
      const result = results.shift();
      if (typeof result === "string") return result;
      if (!options.classifyFailure) throw Error("write failed");
      throw options.classifyFailure({
        message: privateText,
        stdout: privateText,
        ...result,
        stderr: (result.stderr ?? "") + " " + privateText,
      });
    },
    sleep: async (ms) => delays.push(ms),
    onRetry: (reason) => retries.push(reason),
  });
  return { gh, calls, delays, retries };
}

test("only repeats the same GitHub read, with capped backoff and a fresh response", async () => {
  const { gh, calls, delays, retries } = simulation(
    { stderr: "read: connection reset by peer" },
    { stderr: "gh: Bad Gateway (HTTP 502)" },
    '{"id":42,"status":"completed"}',
  );
  assert.deepEqual(await gh(query), { id: 42, status: "completed" });
  assert.deepEqual(calls, [query, query, query]);
  assert.deepEqual(delays, [2000, 8000]);
  assert.deepEqual(retries, ["GH_NETWORK", "GH_SERVER"]);
});

test("attempts are bounded, diagnostics omit raw errors, response bodies and arguments", async () => {
  for (const [error, reason, count] of [
    [{ code: "ETIMEDOUT", signal: "SIGTERM" }, "GH_TIMEOUT", 3],
    [{ stderr: "HTTP 408" }, "GH_TIMEOUT", 3],
    [{ stderr: "gh: Service Unavailable (HTTP 503)" }, "GH_SERVER", 3],
    [{ stderr: "dial tcp: i/o timeout" }, "GH_TIMEOUT", 3],
    [{ stderr: "error connecting to api.github.com" }, "GH_NETWORK", 3],
    [{ stderr: 'Get "https://example.test/": EOF' }, "GH_NETWORK", 3],
    [{ stderr: "dial tcp: connect: connection refused" }, "GH_NETWORK", 3],
    [{ stderr: "write: broken pipe" }, "GH_NETWORK", 3],
    [{ stderr: "connect: no route to host" }, "GH_NETWORK", 3],
    [{ stderr: "lookup example.test: server misbehaving" }, "GH_NETWORK", 3],
    [{ stderr: "stream error: stream ID 1; INTERNAL_ERROR; received from peer" }, "GH_NETWORK", 3],
    [{ stderr: "Client.Timeout exceeded while awaiting headers" }, "GH_TIMEOUT", 3],
    [{ stderr: "unknown failure" }, "GH_QUERY_FAILED", 1],
    [{ stderr: "gh: Bad credentials (HTTP 401) timeout" }, "GH_AUTH", 1],
    [{ stderr: "gh: API rate limit exceeded (HTTP 403)" }, "GH_RATE_LIMIT", 1],
    [{ stderr: "HTTP 429" }, "GH_RATE_LIMIT", 1],
    [{ stderr: "HTTP 403" }, "GH_FORBIDDEN", 1],
    [{ stderr: "gh: Not Found (HTTP 404)" }, "GH_NOT_FOUND", 1],
    [{ stderr: "HTTP 409 unexpected EOF" }, "GH_QUERY_FAILED", 1],
    [{ status: 4 }, "GH_AUTH", 1],
    [{ signal: "SIGINT", stderr: "unexpected EOF" }, "GH_QUERY_FAILED", 1],
    [
      {
        stderr:
          "error connecting to api.github.com: x509: certificate signed by unknown authority",
      },
      "GH_QUERY_FAILED",
      1,
    ],
    [{ code: "ENOENT" }, "GH_UNAVAILABLE", 1],
    [privateText, "GH_INVALID_RESPONSE", 1],
  ]) {
    const { gh, calls } = simulation(error, error, error);
    await assert.rejects(gh(["api", endpoint + "?q=" + privateText]), (e) => {
      assert.equal(issueFor(e).reason, reason);
      assert.ok(
        ![String(e), safeFailure(e), JSON.stringify(e), e.stack]
          .join()
          .includes(privateText),
      );
      assert.equal(e.cause, undefined);
      return true;
    });
    assert.equal(calls.length, count, reason);
  }
});

test("GitHub mutations, implicit POST, downloads and unrelated targets are never replayed", async () => {
  for (const args of [
    ["api", endpoint + "/rerun", "--method", "POST"],
    [
      "api",
      "repos/example/project/actions/workflows/cli.yml/dispatches",
      "-f",
      "ref=main",
    ],
    ["api", endpoint, "--input", "-"],
    ["release", "create", "v0.0.1"],
    ["release", "download", "v0.0.1"],
    ["api", "repos/example/project-2/actions/runs/42"],
    ["api", "graphql"],
  ]) {
    const { gh, calls, delays } = simulation({ stderr: "HTTP 503" }, "{}");
    await assert.rejects(gh(args), /write failed/);
    assert.equal(calls.length, 1);
    assert.deepEqual(delays, []);
  }
});

test("a recovered workflow list rechecks the dispatch target before any write", async () => {
  const { gh, calls } = simulation(
    { stderr: "HTTP 502" },
    '{"workflow_runs":[]}',
  );
  const state = { workflows: {} };
  await assert.rejects(
    workflow({
      name: "pages",
      sha: "1".repeat(40),
      repository,
      state,
      gh,
      beforeDispatch() {
        assert.equal(calls.length, 2);
        throw Error("Remote main moved");
      },
      save() {
        assert.fail("Must not record a dispatch");
      },
    }),
    /Remote main moved/,
  );
  assert.deepEqual(state.workflows, {});
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], calls[1]);
});
