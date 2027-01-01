import assert from "node:assert/strict";
import test from "node:test";
import { assertRun, ownsDispatch, selectStages, stages } from "./release/core.mjs";
import { githubClient, GitHubReadError } from "./release/github.mjs";

// Exhaust the small control spaces. No git, gh, shell, clock or live services.
function* product(...axes) {
  if (!axes.length) return yield [];
  const [first, ...rest] = axes;
  for (const x of first)
    for (const suffix of product(...rest)) yield [x, ...suffix];
}

test("stage selection is ordered, idempotent and adds only required CI", () => {
  const delivery = ["release", "cli", "images", "pages", "server", "report"];
  for (const mask of product(...stages.map(() => [false, true]))) {
    const selected = stages.filter((_, i) => mask[i]);
    const flags = list => new Set(list.map(stage => "--" + stage));
    const actual = selectStages(flags(selected.toReversed()));
    const expected = new Set(selected);
    if (delivery.some(stage => expected.has(stage))) expected.add("ci");
    assert.deepEqual(actual, stages.filter(stage => expected.has(stage)));
    assert.deepEqual(selectStages(flags(actual)), actual);
  }
});

test("recovery requires both the pinned workflow and a receipt or exact request marker", () => {
  const run = { id: 42, display_title: "marker", head_sha: "commit", head_branch: "main",
    event: "workflow_dispatch", path: ".github/workflows/images.yml" };
  const bit = [false, true];
  for (const [requested, sameID, receipt, title] of product(bit, bit, [undefined, 42, 41], bit)) {
    const saved = { requested_at: requested ? "time" : undefined, id: sameID ? 42 : 41,
      dispatch_run_id: receipt, request_title: title ? "marker" : "another" };
    const owned = requested && sameID && (receipt === 42 || (receipt === undefined && title));
    assert.equal(ownsDispatch(saved, run), owned);
  }
  for (const [sha, branch, event, path, ok] of product(bit, bit, bit, bit, bit)) {
    const candidate = { ...run, status: "completed", conclusion: ok ? "success" : "failure" };
    if (!sha) candidate.head_sha = "other";
    if (!branch) candidate.head_branch = "other";
    if (!event) candidate.event = "push";
    if (!path) candidate.path = ".github/workflows/pages.yml";
    const check = () => assertRun(candidate, "commit", { workflow: "images.yml" });
    if (sha && branch && event && path && ok) assert.equal(check(), candidate);
    else assert.throws(check);
  }
});

test("only transient reads retry, stopping at first definitive result or third attempt", async () => {
  const outcomes = {
    ok: [null, false], malformed: ["GH_INVALID_RESPONSE", false],
    "HTTP 401": ["GH_AUTH", false], "HTTP 403": ["GH_FORBIDDEN", false],
    "HTTP 404": ["GH_NOT_FOUND", false], "HTTP 429": ["GH_RATE_LIMIT", false],
    "HTTP 503": ["GH_SERVER", true], "unexpected EOF": ["GH_NETWORK", true],
    "HTTP 408": ["GH_TIMEOUT", true],
  };
  const alphabet = Object.keys(outcomes);
  const repository = "example/test";
  const read = ["api", "repos/example/test/actions/runs"];
  for (const trace of product(alphabet, alphabet, alphabet)) {
    const waits = [], retries = [];
    let calls = 0;
    const client = githubClient({ repository, onRetry: code => retries.push(code),
      sleep: async ms => waits.push(ms),
      execute: (_, _args, options) => {
        const token = trace[calls++];
        if (token === "ok") return '{"ok":true}';
        if (token === "malformed") return "private-response";
        throw options.classifyFailure({ stderr: token + ": private-detail" });
      },
    });
    const stop = trace.findIndex(token => !outcomes[token][1]);
    const index = stop < 0 ? 2 : stop;
    const reason = outcomes[trace[index]][0];
    if (reason) {
      await assert.rejects(client(read), err =>
        err instanceof GitHubReadError && err.reason === reason && !String(err).includes("private"));
    } else assert.deepEqual(await client(read), { ok: true });
    assert.equal(calls, index + 1);
    assert.deepEqual(waits, [2000, 8000].slice(0, index));
    assert.deepEqual(retries, trace.slice(0, index).map(token => outcomes[token][0]));
  }
  for (const suffix of [["-f", "field=x"], ["--input", "-"], ["-X", "POST"], ["--method", "DELETE"]]) {
    for (const reason of ["GH_NETWORK", "GH_TIMEOUT", "GH_SERVER"]) {
      let calls = 0;
      const client = githubClient({ repository, sleep: async () => assert.fail("unexpected retry"),
        execute: () => { calls++; throw new GitHubReadError(reason); } });
      await assert.rejects(client([...read, ...suffix]), GitHubReadError);
      assert.equal(calls, 1);
    }
  }
});
