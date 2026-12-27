import { execFileSync } from "node:child_process";

const git = (...args) =>
  execFileSync("git", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });

// The release worker appends exactly one verification commit. Match the push
// boundary as well as the patch, so the last commit cannot mask earlier changes.
function verificationOnly() {
  const { GITHUB_SHA: head, PUSH_BEFORE: base } = process.env;
  if (
    process.env.GITHUB_EVENT_NAME !== "push" ||
    process.env.GITHUB_REF !== "refs/heads/main" ||
    process.env.PUSH_FORCED !== "false" ||
    !/^[0-9a-f]{40}$/.test(head) ||
    !/^[0-9a-f]{40}$/.test(base) ||
    git("rev-list", "-1", "--parents", "HEAD").trim() !== `${head} ${base}`
  )
    return false;

  // Require one modification of an existing regular file. NUL separators
  // prevent unusual filenames from being interpreted as additional records.
  const changes = git(
    "diff",
    "--raw",
    "--no-ext-diff",
    "--no-renames",
    "--no-abbrev",
    "--ignore-submodules=none",
    "-z",
    base,
    head,
    "--",
  );
  return /^:100644 100644 [0-9a-f]{40} [0-9a-f]{40} M\0docs\/VERIFICATION\.md\0$/.test(changes);
}

try {
  console.log("verification_only=" + verificationOnly());
} catch {
  console.log("verification_only=false");
}
