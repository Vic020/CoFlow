import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const registryPath = "apps/cli/commands.json";
const referencePath = "skills/coflow/references/cli-commands.md";

const cell = (value) => value.replaceAll("|", "\\|").replaceAll("\n", " ");
const code = (value) => `\`${cell(value)}\``;

export async function syncCLIReference(root, { check = false } = {}) {
  const registry = JSON.parse(await readFile(path.join(root, registryPath), "utf8"));
  const commands = Object.keys(registry).sort();
  // The Go receipt validator and the browser must allow the same routes.
  const routes = commands.filter(name => registry[name].browser === true).map(name => {
    const {method, path, flags} = registry[name];
    if (!method || !path || !Array.isArray(flags)) {
      throw new Error(`Missing browser route fields for ${name}.`);
    }
    return "  " + JSON.stringify(name) + ": " + JSON.stringify({method, path, flags});
  });
  const routePath = path.join(root, "apps/api/internal/httpapi/cli_browser.json");
  const manifest = "{\n" + routes.join(",\n") + "\n}\n";
  if (check) {
    if (manifest !== await readFile(routePath, "utf8"))
      throw new Error("Stale browser routes. Run node scripts/sync-cli-reference.mjs.");
  } else {
    await writeFile(routePath, manifest);
  }
  const lines = [
    "# CoFlow CLI command list",
    "",
    "<!-- Generated from apps/cli/commands.json. Run node scripts/sync-cli-reference.mjs. -->",
    "",
    `This table lists all ${commands.length} registered commands. See the [CLI guide](cli.md) for workflows and \`coflow help COMMAND --json\` for flags and examples in your installed version.`,
    "",
    "Commands marked Browser accept `--submit` for a tracked request or `--prepare` for a local draft. Review either in **Agent credentials → Review CLI request**. Device login and grant instead use a browser pairing code. Scope cells show the scopes declared for the command. Identity, workspace and object permissions still apply.",
    "",
    "| Usage | Purpose | Effect | Declared scopes |",
    "| --- | --- | --- | --- |",
    ...commands.map((name) => {
      const command = registry[name];
      const effect = command.direct ? command.effect+" · Optional browser" : command.browser ? `${command.effect} · Browser` : command.effect;
      return `| ${code(command.usage)} | ${cell(command.description)} | ${effect} | ${command.scopes.map(code).join(", ") || "—"} |`;
    }),
    "",
    "Built-in entry points: `coflow help [COMMAND]`, `coflow --help`, and `coflow --version` (alias `coflow version`).",
    "",
  ];
  const file = path.join(root, referencePath);
  const content = lines.join("\n");
  if (check) {
    if (content !== await readFile(file, "utf8").catch((error) => {
      if (error.code === "ENOENT") return "";
      throw error;
    })) {
      throw new Error(`${referencePath} is stale. Run node scripts/sync-cli-reference.mjs and include the result.`);
    }
  } else {
    await writeFile(file, content);
  }
  return commands.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const check = process.argv.includes("--check");
  const count = await syncCLIReference(root, { check });
  console.log(`CoFlow CLI reference ${check ? "verified" : "generated"} for ${count} commands.`);
}
