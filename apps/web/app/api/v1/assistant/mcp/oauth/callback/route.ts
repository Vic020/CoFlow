import type { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

// Caddy normally sends /api directly to Go. With a standalone Next server
// the catch-all proxy also logs the full target URL on upstream failure.
// Keep the callback out of that path. Only Go can validate the grant.
export async function GET(req: NextRequest) {
  let result = "failed";
  try {
    const base = process.env.API_BASE_URL || "http://127.0.0.1:8080";
    const upstream = new URL("/api/v1/assistant/mcp/oauth/callback", base);
    upstream.search = new URL(req.url).search;
    const session = req.cookies.get("coflow_session")?.value;
    const response = await fetch(upstream, {
      headers: session ? { cookie: "coflow_session=" + encodeURIComponent(session) } : {},
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
    const location = response.headers.get("location");
    await response.body?.cancel();
    if (response.status === 303 && location) {
      const redirect = new URL(location, base);
      const status = redirect.searchParams.get("mcp_oauth");
      if (redirect.pathname === "/assistant" && (status === "connected" || status === "cancelled")) {
        result = status;
      }
    }
  } catch {
    // The underlying exception may contain the full URL.
  }
  return new Response(null, {
    status: 303,
    headers: {
      Location: "/assistant?mcp_oauth=" + result,
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
