import routes from "../../api/internal/httpapi/cli_browser.json" with { type: "json" };

// The generated allowlist is shared with the Go receipt validator.
type BrowserCommand = { method: string; path: string; flags: string[] };
const registry: Record<string, BrowserCommand> = routes;

// Limit pasted requests to operations explicitly marked for browser confirmation.
export function browserOperation(commandName: string, method: string, path: string) {
  if (!Object.hasOwn(registry, commandName)) return null;
  const command = registry[commandName];
  if (!command.path || command.method !== method || typeof path !== "string" || /[#\\]/.test(path)) return null;
  const [pathname, query, ...extra] = path.split("?");
  if (extra.length) return null;
  const allowed = new Set(command.flags.map((flag) => flag.slice(2).replaceAll("-", "_")));
  const used = new Set();
  for (const key of new URLSearchParams(query).keys()) {
    if (method !== "GET" || !allowed.has(key) || used.has(key)) return null;
    used.add(key);
  }
  const pattern = command.path.split("/");
  const parts = pathname.split("/");
  if (pattern.length !== parts.length) return null;
  for (const [index, segment] of pattern.entries()) {
    if (!segment.startsWith("{")) {
      if (segment !== parts[index]) return null;
      continue;
    }
    try {
      const id = decodeURIComponent(parts[index]);
      if (!id || id === "." || id === ".." || /[/\\%?#\x00-\x1f]/.test(id)) return null;
    } catch {
      return null;
    }
  }
  return command;
}

type CLIRequest = {
  command: string;
  method: string;
  path: string;
  server: string;
  team_id: string;
  user_id: string;
  request_id?: string;
  expires_at?: string;
  body?: Record<string, unknown>;
};

export function parseRequest(input: string, origin: string): CLIRequest {
  const value = JSON.parse(input);
  if (!value || typeof value.command !== "string" || !browserOperation(value.command, value.method, value.path)
    || (("request_id" in value || "status" in value || "expires_at" in value)
      && (typeof value.request_id !== "string" || !/^[0-9a-f]{32}$/.test(value.request_id)
        || value.status !== "pending" || typeof value.expires_at !== "string" || !Number.isFinite(Date.parse(value.expires_at))))
    || typeof value.server !== "string" || !value.team_id || !value.user_id
    || (value.body !== undefined && (!value.body || typeof value.body !== "object" || Array.isArray(value.body)))) {
    throw new Error();
  }
  const server = new URL(value.server);
  if (server.origin !== origin || server.username || server.password
    || server.pathname !== "/" || server.search || server.hash) throw new Error();
  return value;
}

// Links only open a tracked permission preview. No other CLI action accepts
// drafts from the address bar. The signed-in owner still approves explicitly.
export function parsePermissionLink(hash: string, origin: string) {
  if (!hash.startsWith("#permissions=") || hash.length > 8192) throw new Error();
  const params = new URLSearchParams(hash.slice(1));
  if (params.size !== 1) throw new Error();
  const review = parseRequest(params.get("permissions") ?? "", origin);
  if (review.command !== "auth permissions" || !review.request_id) throw new Error();
  return review;
}
