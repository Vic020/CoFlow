import type { NextConfig } from "next";
import path from "node:path";

// Keep the Docker entry point at standalone/apps/web/server.js even when a
// parent directory contains another lockfile. Next can load this config as CJS or ESM.
const root = path.resolve(
  typeof __dirname === "string" ? __dirname : import.meta.dirname,
  "../..",
);
const demo = process.env.NEXT_PUBLIC_COFLOW_PUBLIC_DEMO === "true";
const config: NextConfig = {
  // The MCP authorization response carries a short-lived code and state.
  logging: {
    incomingRequests: { ignore: [/^\/api\/v1\/assistant\/mcp\/oauth\/callback\b/] },
  },
  outputFileTracingRoot: root,
  turbopack: { root },
  output: demo ? "export" : "standalone",
  distDir: demo ? ".next-pages" : process.env.COFLOW_WEB_DIST_DIR || ".next",
  ...(demo
    ? {
        // All static pages use TSX. Exclude the server-only OAuth route.ts
        // so an offline Pages export never handles authorization responses.
        pageExtensions: ["tsx", "jsx", "js"],
        basePath: process.env.NEXT_PUBLIC_COFLOW_BASE_PATH || "",
        trailingSlash: true,
        images: { unoptimized: true },
      }
    : {
        // Let the API finish a 55s model turn and return its own timeout.
        experimental: { proxyTimeout: 65_000 },
        async headers() {
          return [
            {
              source: "/:path*",
              headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
            },
            {
              source: "/agent/coflow/:path*",
              headers: [
                { key: "Content-Type", value: "text/markdown; charset=utf-8" },
                { key: "X-Content-Type-Options", value: "nosniff" },
              ],
            },
            {
              source: "/agent/coflow/manifest.json",
              headers: [{ key: "Content-Type", value: "application/json; charset=utf-8" }],
            },
          ];
        },
        async rewrites() {
          return [
            {
              source: "/api/:path*",
              destination: `${process.env.API_BASE_URL || "http://127.0.0.1:8080"}/api/:path*`,
            },
          ];
        },
      }),
};
export default config;
