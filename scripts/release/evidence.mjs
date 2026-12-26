import { mkdtempSync, rmdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { command, privatePath } from "./core.mjs";
import { verificationDraft } from "./verify.mjs";

const file = "docs/VERIFICATION.md";

// A pinned worktree isolates both local checks and the one public evidence file
// from edits, new commits and staged files in the developer's main worktree.
export function isolated({ root, directory, sha }, action) {
  privatePath(root, directory, { directory: true });
  const cwd = mkdtempSync(path.join(directory, "checkout-"));
  rmdirSync(cwd);
  const worktree = (...args) =>
    command("git", ["worktree", ...args], { cwd: root });
  worktree("add", "--quiet", "--detach", cwd, sha);
  try {
    return action(cwd);
  } finally {
    // Only the freshly-created, disposable checkout is eligible for cleanup.
    worktree("remove", "--force", cwd);
  }
}

export function publishEvidence(context) {
  const { root, sha, version, state, save, remoteSHA } = context;
  const git = (...args) => command("git", args, { cwd: root }).trim();
  const before = command("git", ["show", sha + ":" + file], { cwd: root });
  const i = before.search(/^## /m);
  if (
    i < 0 ||
    before.split("\n").some((line) => line.startsWith("## " + version + " "))
  )
    throw Error("Cannot safely insert verification section.");
  const after =
    before.slice(0, i) + verificationDraft(context) + before.slice(i);
  if (!state.docs_intent) {
    if (remoteSHA() !== sha)
      throw Error("Remote main moved before evidence commit.");
    state.docs_intent = isolated(context, (cwd) => {
      const local = (...args) => command("git", args, { cwd }).trim();
      if (!local("ls-files", "-s", file).startsWith("100644 "))
        throw Error("Unexpected evidence file type.");
      writeFileSync(path.join(cwd, file), after);
      for (const name of ["version:check", "docs:check"])
        command("npm", ["run", name], { cwd, timeout: 180000 });
      local("diff", "--check");
      local(
        "commit",
        "-m",
        "Record CoFlow " + version + " release and deployment checks",
        "--",
        file,
      );
      return local("rev-parse", "HEAD");
    });
    save();
  }
  const doc = state.docs_intent;
  if (
    !/^[a-f0-9]{40}$/.test(doc) ||
    git("show", "-s", "--format=%P", doc) !== sha ||
    git("diff", "--name-only", sha, doc) !== file ||
    command("git", ["show", doc + ":" + file], { cwd: root }) !== after
  )
    throw Error("Unexpected evidence commit.");
  const remote = remoteSHA();
  if (remote === sha) git("push", "origin", doc + ":refs/heads/main");
  if (remoteSHA() !== doc)
    throw Error("Remote main moved during evidence publication.");
  if (
    git("branch", "--show-current") === "main" &&
    git("rev-parse", "HEAD") === sha &&
    !git("status", "--porcelain")
  )
    git("merge", "--ff-only", doc);
  return {
    verified: true,
    sha: doc,
    source: sha,
    local_sync: git("rev-parse", "HEAD") === doc,
  };
}
