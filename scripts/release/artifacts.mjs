import { createHash } from "node:crypto";
import { command, parseJSON } from "./core.mjs";

export async function verifyImages(run, { version, sha, repository, profile }) {
  const repo = repository.toLowerCase(),
    refs = {};
  async function fetchChecked(url, headers = {}) {
    const r = await fetch(url, {
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    });
    if (!r.ok) throw Error("Anonymous registry verification failed.");
    return r;
  }
  for (const service of ["api", "web"]) {
    const image = `${repo}-${service}`,
      imageTag = `${version}-${sha.slice(0, 12)}-${run.id}.${run.run_attempt}`;
    const token = await (
      await fetchChecked(
        `https://ghcr.io/token?service=ghcr.io&scope=repository:${image}:pull`,
      )
    ).json();
    const r = await fetchChecked(
      `https://ghcr.io/v2/${image}/manifests/${imageTag}`,
      {
        Authorization: `Bearer ${token.token}`,
        Accept:
          "application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json",
      },
    );
    const bytes = Buffer.from(await r.arrayBuffer());
    if (bytes.length > 1048576) throw Error("Registry manifest is too large.");
    const digest = "sha256:" + createHash("sha256").update(bytes).digest("hex");
    const manifest = JSON.parse(bytes);
    if (
      r.headers.get("docker-content-digest") !== digest ||
      !manifest.manifests?.some(
        (x) =>
          x.platform?.architecture === "amd64" && x.platform.os === "linux",
      )
    )
      throw Error("Image digest/platform mismatch.");
    if (profile) {
      const entry = manifest.manifests.find(
        (x) =>
          x.platform?.os === "linux" && x.platform.architecture === "amd64",
      );
      async function blob(type, expected) {
        if (!/^sha256:[0-9a-f]{64}$/.test(expected))
          throw Error("Invalid image digest.");
        const res = await fetch(
          "https://ghcr.io/v2/" + image + "/" + type + "/" + expected,
          {
            headers: {
              Authorization: "Bearer " + token.token,
              Accept:
                "application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json",
            },
            signal: AbortSignal.timeout(30000),
          },
        );
        const bytes = Buffer.from(await res.arrayBuffer());
        if (
          !res.ok ||
          bytes.length > 1048576 ||
          "sha256:" + createHash("sha256").update(bytes).digest("hex") !==
            expected
        )
          throw Error("Image verification failed.");
        return parseJSON(bytes.toString());
      }
      const platform = await blob("manifests", entry.digest);
      const build = await blob("blobs", platform.config.digest);
      const labels = build.config?.Labels;
      if (
        build.os !== "linux" ||
        build.architecture !== "amd64" ||
        labels?.["org.opencontainers.image.version"] !== version ||
        labels?.["org.opencontainers.image.revision"] !== sha ||
        labels?.["org.opencontainers.image.source"] !==
          "https://github.com/" + repository
      )
        throw Error("Image labels do not match release.");
    }
    refs[service] = `ghcr.io/${image}@${digest}`;
  }
  return refs;
}

export async function verifyPages({ config, root, sha, version, paths }) {
  const base = config.pages_url;
  if (
    !base ||
    new URL(base).protocol !== "https:" ||
    new URL(base).hostname !==
      config.repository.split("/")[0].toLowerCase() + ".github.io"
  )
    throw Error("Configure the public github.io Pages URL.");
  const files = [
    ["/agent/coflow/SKILL.md", "skills/coflow/SKILL.md"],
    ["/agent/openapi.yaml", "docs/openapi.yaml"],
    ...["skills/coflow/manifest.json", "scripts/install-cli.sh"]
      .filter((path) => paths.includes(path))
      .map((path) => [
        path.endsWith(".sh")
          ? "/agent/install-cli.sh"
          : "/agent/coflow/manifest.json",
        path,
      ]),
    ...paths
      .filter(
        (p) => p.startsWith("skills/coflow/references/") && p.endsWith(".md"),
      )
      .map((p) => [
        "/agent/coflow/references/" +
          p.slice("skills/coflow/references/".length),
        p,
      ]),
  ];
  for (const [url, file] of files) {
    const r = await fetch(
      base.replace(/\/$/, "") + url + "?verify=" + version,
      { redirect: "error", signal: AbortSignal.timeout(20000) },
    );
    if (
      !r.ok ||
      (await r.text()) !==
        command("git", ["show", sha + ":" + file], { cwd: root })
    )
      throw Error("Pages canonical download differs from pinned source.");
  }
  const r = await fetch(base.replace(/\/$/, "") + "/api/v1/meta", {
    redirect: "error",
    signal: AbortSignal.timeout(20000),
  });
  if (r.status !== 404)
    throw Error("Public demo must not have a real API backend.");
}
