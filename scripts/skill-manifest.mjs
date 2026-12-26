import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";

// Hash the exact bytes served by the installer, with paths relative to SKILL.md.
export async function skillManifest(root, version) {
  const dir = new URL("skills/coflow/", root);
  const refs = await readdir(new URL("references/", dir));
  const paths = [
    "SKILL.md",
    ...refs
      .filter((file) => file.endsWith(".md"))
      .sort()
      .map((file) => "references/" + file),
  ];
  const files = {};
  for (const path of paths)
    files[path] = createHash("sha256")
      .update(await readFile(new URL(path, dir)))
      .digest("hex");
  return JSON.stringify({ version, files }, null, 2) + "\n";
}
