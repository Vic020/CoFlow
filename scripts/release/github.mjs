import { setTimeout as delay } from "node:timers/promises";
import { command, parseJSON } from "./core.mjs";

// Never pass gh output, arguments or its original Error to a checkpoint or log.
export class GitHubReadError extends Error {
  constructor(reason, status) {
    super(
      `GitHub query failed (${reason}${status ? ", HTTP " + status : ""}).`,
    );
    this.reason = reason;
    this.status = status;
  }
}

function classify(error) {
  const text = String(error.stderr ?? "").slice(0, 8192);
  const status = Number(
    text.match(/\bHTTP(?:\/\d(?:\.\d)?)?\s+([45]\d\d)\b/i)?.[1],
  );
  if (status) {
    if (status === 429 || (status === 403 && /rate limit/i.test(text)))
      return new GitHubReadError("GH_RATE_LIMIT", status);
    const reasons = {
      401: "GH_AUTH",
      403: "GH_FORBIDDEN",
      404: "GH_NOT_FOUND",
      408: "GH_TIMEOUT",
    };
    return new GitHubReadError(
      reasons[status] ?? (status >= 500 ? "GH_SERVER" : "GH_QUERY_FAILED"),
      status,
    );
  }
  if (error.code === "ETIMEDOUT") return new GitHubReadError("GH_TIMEOUT");
  if (error.code === "ENOENT" || error.code === "EACCES")
    return new GitHubReadError("GH_UNAVAILABLE");
  if (!error.signal && !/x509:|certificate verify failed/i.test(text)) {
    if (
      error.status === 4 ||
      /gh auth login|authentication required/i.test(text)
    )
      return new GitHubReadError("GH_AUTH");
    if (
      /i\/o timeout|TLS handshake timeout|context deadline exceeded|connection timed out|Client\.Timeout exceeded while awaiting headers|ETIMEDOUT/i.test(
        text,
      )
    )
      return new GitHubReadError("GH_TIMEOUT");
    if (
      /connection reset|unexpected EOF|connection refused|broken pipe|no route to host|network is unreachable|ECONNRESET|EAI_AGAIN/i.test(text) ||
      /no such host|temporary failure in name resolution|server misbehaving|error connecting to api\.github\.com/i.test(text) ||
      /(?:^|:\s+)EOF\b|stream error: stream ID \d+; (?:INTERNAL_ERROR|REFUSED_STREAM)\b/i.test(text)
    )
      return new GitHubReadError("GH_NETWORK");
  }
  return new GitHubReadError("GH_QUERY_FAILED");
}

// Only the bare repository API reads used by this runner can be repeated.
// In particular, gh api with fields can implicitly POST even without --method.
export function githubClient({
  cwd,
  repository,
  onRetry,
  sleep = delay,
  execute = command,
}) {
  const prefix = "repos/" + repository + "/";
  return async (args, json = true) => {
    const read =
      args.length === 2 &&
      args[0] === "api" &&
      args[1].startsWith(prefix) &&
      args[1].length > prefix.length;
    const options = { cwd, timeout: args[1] === "download" ? 300000 : 60000 };
    if (!read) {
      const output = execute("gh", args, options);
      return json ? parseJSON(output) : output;
    }
    const backoff = [2000, 8000];
    for (let attempt = 0; ; attempt++) {
      let output;
      try {
        output = execute("gh", args, { ...options, classifyFailure: classify });
      } catch (error) {
        if (
          !(error instanceof GitHubReadError) ||
          attempt >= backoff.length ||
          !["GH_NETWORK", "GH_TIMEOUT", "GH_SERVER"].includes(error.reason)
        )
          throw error;
        onRetry?.(error.reason);
        await sleep(backoff[attempt]);
        continue;
      }
      if (!json) return output;
      try {
        return parseJSON(output);
      } catch {
        throw new GitHubReadError("GH_INVALID_RESPONSE");
      }
    }
  };
}
