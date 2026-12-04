// FLOW-553: Claude Code PreToolUse hook (.claude/settings.json). Before a Bash
// command that runs `git push` in this repo, it runs `npm run verify` (static,
// unit and, FLOW-554, the affected Playwright specs) and blocks the push when
// it fails: exit code 2 hands verify's short report back to the agent. A push
// that only merges `main` in is checked the same way.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// True for a shell command that runs `git push` (also after `&&`, `;` or a
// pipe, and with git options such as `-C <dir>`), not for text that merely
// mentions it, such as a commit message.
export function isGitPush(command) {
  const segments = command.split(/&&|\|\||[;|\n]/);
  return segments.some((segment) => /^\s*(?:\w+=\S*\s+)*git(?:\s+-[Cc]\s+\S+|\s+--?[\w-]+(?:=\S+)?)*\s+push\b/.test(segment));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  let input = {};
  try {
    input = JSON.parse(readFileSync(0, "utf8"));
  } catch {
    process.exit(0);
  }
  const command = input?.tool_input?.command ?? "";
  if (!isGitPush(command)) process.exit(0);
  // Only this repo's pushes: a push from another repository's folder passes.
  let cwd;
  try {
    cwd = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: input.cwd || process.cwd(), encoding: "utf8" }).trim();
  } catch {
    process.exit(0);
  }
  if (!existsSync(join(cwd, "scripts/verify.mjs"))) process.exit(0);
  const result = spawnSync("npm", ["run", "-s", "verify"], { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, shell: process.platform === "win32" });
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`.trim();
  if (result.status === 0) {
    console.log(output);
    process.exit(0);
  }
  console.error(`git push blocked: npm run verify failed. Fix these, commit, and push again.\n\n${output}`);
  process.exit(2);
}
