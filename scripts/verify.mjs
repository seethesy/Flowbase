// FLOW-553: `npm run verify` runs, before a push, what CI's `static` and
// `unit` jobs would run for this branch. FLOW-554: it then runs the Playwright
// specs CI's affected tier would choose, on `desktop` (and `webkit-offline`
// where WebKit is installed). The selection is scripts/select-tests.mjs's
// `plan` for the affected tier, on the files the branch changes from its
// merge base with origin/main, plus uncommitted and untracked files.
//
// Output is one line per check; a failing check also prints the end of its
// output, and its whole log is in .verify/<check>.log. Exit code 1 when any
// check fails, which is what the pre-push hook (scripts/pre-push-hook.mjs)
// blocks on.
//
//   npm run verify                  static, unit and e2e checks
//   npm run verify -- --no-e2e      static and unit checks only
//   npm run verify:e2e              the Playwright selection only
//   npm run verify -- --list        print the plan, run nothing
//   --base <ref>                    compare with <ref> instead of origin/main
//   --force                         run checks that already passed on this tree
//   --specs <spec files...>         Playwright on these specs instead (last option)
//
// A part (static and unit checks, or Playwright) that passed is not run again
// while the working tree and base stay the same: `npm run verify:e2e` in the
// e2e-runner subagent and `npm run verify -- --no-e2e` before a push leave the
// pre-push hook's `npm run verify` nothing to repeat.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { homedir, platform } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { readManifest } from "./e2e-shards.mjs";
import { globToRegExp, listSpecs, readMap } from "./select-e2e.mjs";
import { NO_TESTS, plan, readTests } from "./select-tests.mjs";

const LINTABLE = /\.(?:[cm]?[jt]sx?)$/;
const OFFLINE_SPEC = /offline\.spec\.ts$/;
const LOG_DIR = ".verify";
const TAIL_LINES = 60;

const matches = (file, globs) => globs.some((glob) => globToRegExp(glob).test(file));
const git = (args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const lines = (text) => text.split("\n").map((line) => line.trim()).filter(Boolean);

// Files this branch changes: committed since the merge base with `base`,
// plus staged, unstaged and untracked files.
export function localChanges(base = "origin/main") {
  const mergeBase = git(["merge-base", base, "HEAD"]).trim();
  const files = new Set([
    ...lines(git(["diff", "--name-only", mergeBase])),
    ...lines(git(["ls-files", "--others", "--exclude-standard"])),
  ]);
  return [...files].map((file) => file.replace(/\\/g, "/")).sort();
}

// Identifies the tree verify checked: base, HEAD, uncommitted changes and the
// untracked files' contents.
export function treeFingerprint(base = "origin/main") {
  const untracked = lines(git(["ls-files", "--others", "--exclude-standard"]));
  const hash = createHash("sha256");
  hash.update(git(["merge-base", base, "HEAD"]));
  hash.update(git(["rev-parse", "HEAD"]));
  hash.update(git(["diff", "HEAD", "--binary"]));
  for (const file of untracked) hash.update(`${file}\0`).update(existsSync(file) ? readFileSync(file) : "");
  return hash.digest("hex");
}

const stampPath = (part) => join(LOG_DIR, `passed-${part}`);
const alreadyPassed = (part, print) => existsSync(stampPath(part)) && readFileSync(stampPath(part), "utf8") === print;
const markPassed = (part, print) => {
  mkdirSync(LOG_DIR, { recursive: true });
  writeFileSync(stampPath(part), print);
};

// The Playwright specs to run locally. CI's selection, except that a change
// CI answers with every spec (a shared foundation) runs the smoke specs and the
// changed spec files here: the full suite stays in CI.
export function localSpecs(selection, specs, map, changed = []) {
  if (selection.mode === "skip") return { specs: [], note: "no browser-visible change" };
  if (selection.mode === "full") {
    const chosen = specs.filter((spec) => matches(spec, map.smoke) || changed.includes(spec));
    return { specs: chosen, note: "CI runs every spec for this change; locally the smoke specs and changed specs (the full suite stays in CI)" };
  }
  return { specs: selection.specs, note: "" };
}

// The checks for these changed files, in run order. `group` "static" checks
// run in parallel, the rest one after another.
export function verifyPlan(changed, { tests, map, specs, manifest, exists = existsSync }) {
  const result = plan({ tier: "affected", changed, map, specs, manifest, tests, exists });
  const testable = changed.some((file) => !matches(file, NO_TESTS));
  const checks = [{ name: "docs links", group: "static", cmd: ["npm", "run", "-s", "docs:check-links"] }];
  if (testable) {
    checks.push(
      { name: "typecheck", group: "static", cmd: ["npm", "run", "-s", "typecheck"] },
      { name: "typecheck:worker", group: "static", cmd: ["npm", "run", "-s", "typecheck:worker"] },
      { name: "migration drift", group: "static", cmd: ["npm", "run", "-s", "db:check"] },
      { name: "live-edit keys manifest", group: "static", kind: "manifest" },
    );
    const lint = changed.filter((file) => LINTABLE.test(file) && exists(file));
    if (lint.length) checks.push({ name: "eslint", group: "static", cmd: ["npx", "eslint", "--no-warn-ignored", ...lint] });
  }
  if (result.unit === "full") {
    checks.push(
      { name: "vitest (full)", group: "unit", cmd: ["npx", "vitest", "run"] },
      { name: "vitest worker (full)", group: "unit", cmd: ["npx", "vitest", "run", "--config", "vitest.worker.config.ts"] },
    );
  } else if (result.unit === "related") {
    checks.push(
      { name: `vitest (related, ${result.related.length} files)`, group: "unit", cmd: ["npx", "vitest", "related", "--run", "--passWithNoTests", ...result.related] },
      { name: "vitest worker (related)", group: "unit", cmd: ["npx", "vitest", "related", "--run", "--passWithNoTests", "--config", "vitest.worker.config.ts", ...result.related] },
    );
  }
  const e2e = localSpecs(result.e2e, specs, map, changed);
  return { plan: result, checks, e2e };
}

// --- running checks ---------------------------------------------------------

// Plain text in the logs and the agent's output: no ANSI colours.
const withoutColor = (env) => Object.fromEntries(Object.entries(env).filter(([key]) => key !== "FORCE_COLOR"));

function run(cmd, { env } = {}) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(cmd[0], cmd.slice(1), { env: { ...withoutColor(process.env), ...env, NO_COLOR: "1" }, shell: platform() === "win32" });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("error", (error) => resolve({ ok: false, output: `${output}\n${error.message}`, seconds: 0 }));
    child.on("close", (code) => resolve({ ok: code === 0, output, seconds: Math.round((Date.now() - started) / 1000) }));
  });
}

const MANIFEST = "shared/generated/live-edit-keys.json";
async function manifestCheck() {
  const before = existsSync(MANIFEST) ? readFileSync(MANIFEST, "utf8") : "";
  const result = await run(["node", "scripts/live-edit-keys.mjs"]);
  if (!result.ok) return result;
  if (readFileSync(MANIFEST, "utf8") === before) return result;
  return { ...result, ok: false, output: `${MANIFEST} was out of date. It has been regenerated: check the diff and commit it (and add a shared/live-edit-renames.ts entry for a renamed or removed key).` };
}

function report(name, result) {
  const slug = name.replace(/[^\w]+/g, "-").replace(/^-|-$/g, "");
  mkdirSync(LOG_DIR, { recursive: true });
  writeFileSync(join(LOG_DIR, `${slug}.log`), result.output);
  if (result.ok) {
    console.log(`✓ ${name} (${result.seconds}s)`);
    return;
  }
  // Playwright's per-test progress lines ("[3/24] ...") and blank lines would
  // push the failures out of the tail.
  const tail = result.output.split("\n").filter((line) => line.trim() && !/^\s*\[\d+\/\d+\] /.test(line)).slice(-TAIL_LINES).join("\n");
  console.log(`✗ ${name} (${result.seconds}s), full log: ${LOG_DIR}/${slug}.log`);
  console.log(tail.replace(/^/gm, "    "));
}

const runCheck = (check) => (check.kind === "manifest" ? manifestCheck() : run(check.cmd));

// --- e2e preflight (FLOW-554) -------------------------------------------------

function canReach(host, port) {
  return new Promise((resolve) => {
    const socket = connect({ host, port, timeout: 2000 });
    socket.once("connect", () => { socket.destroy(); resolve(true); });
    socket.once("timeout", () => { socket.destroy(); resolve(false); });
    socket.once("error", () => resolve(false));
  });
}

export const START_POSTGRES = [
  "Postgres is not reachable at DATABASE_URL. Start it, then run verify again:",
  "  Mac (Homebrew): brew services start postgresql@17",
  "  Cloud thread:   pg_ctlcluster 16 main start",
  "First-time setup: docs/development.md, \"Running Playwright locally\".",
].join("\n");

// Cloud containers (Debian's postgresql-common) may come back from a snapshot
// with Postgres stopped; start their clusters once before giving up.
function startLocalClusters() {
  try {
    for (const row of lines(execFileSync("pg_lsclusters", ["-h"], { encoding: "utf8" }))) {
      const [version, cluster, , status] = row.split(/\s+/);
      if (status !== "online") execFileSync("pg_ctlcluster", [version, cluster, "start"], { stdio: "ignore" });
    }
    return true;
  } catch {
    return false;
  }
}

// CI's database URL, used when DATABASE_URL is unset (docs/development.md).
export const DEFAULT_DATABASE_URL = "postgres://flowbase:flowbase@localhost:5432/flowbase_ci";

async function databaseReady() {
  process.env.DATABASE_URL ||= DEFAULT_DATABASE_URL;
  const url = process.env.DATABASE_URL;
  const { hostname, port } = new URL(url);
  const host = hostname.replace(/^\[|\]$/g, "");
  if (await canReach(host, Number(port || 5432))) return null;
  if (["localhost", "127.0.0.1", "::1"].includes(host) && startLocalClusters()) {
    for (let i = 0; i < 10; i++) {
      if (await canReach(host, Number(port || 5432))) return null;
      await new Promise((done) => setTimeout(done, 500));
    }
  }
  return START_POSTGRES;
}

const browsersRoot = () =>
  process.env.PLAYWRIGHT_BROWSERS_PATH ||
  (platform() === "darwin" ? join(homedir(), "Library/Caches/ms-playwright") : platform() === "win32" ? join(homedir(), "AppData/Local/ms-playwright") : join(homedir(), ".cache/ms-playwright"));

const CHROME_BINARIES = ["chrome-linux64/chrome", "chrome-linux/chrome"];

// The browsers Playwright can use. When the locked @playwright/test wants a
// Chromium revision that is not installed but another one is (the cloud image
// ships its own under /opt/pw-browsers and cannot download), returns that
// binary as `chromiumPath` for playwright.config.ts (E2E_CHROMIUM_PATH).
export function findBrowsers(root = browsersRoot(), wanted = JSON.parse(readFileSync("node_modules/playwright-core/browsers.json", "utf8")).browsers) {
  const revision = (name) => wanted.find((browser) => browser.name === name)?.revision;
  const installed = existsSync(root) ? readdirSync(root) : [];
  const has = (folder) => installed.includes(folder);
  const webkit = has(`webkit-${revision("webkit")}`);
  if (has(`chromium-${revision("chromium")}`)) return { chromium: true, chromiumPath: null, webkit };
  const fallback = installed
    .filter((folder) => /^chromium-\d+$/.test(folder))
    .sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]))
    .flatMap((folder) => CHROME_BINARIES.map((binary) => join(root, folder, binary)))
    .find((path) => existsSync(path));
  return { chromium: Boolean(fallback), chromiumPath: fallback ?? null, webkit };
}

async function runE2e(e2e) {
  if (!e2e.specs.length) {
    console.log(`- playwright: skipped (${e2e.note})`);
    return true;
  }
  console.log(`Playwright specs (${e2e.specs.length})${e2e.note ? `: ${e2e.note}` : ""}`);
  for (const spec of e2e.specs) console.log(`  ${spec}`);
  const dbProblem = await databaseReady();
  if (dbProblem) {
    console.log(`✗ playwright: ${dbProblem.replace(/\n/g, "\n    ")}`);
    return false;
  }
  const browsers = findBrowsers();
  if (!browsers.chromium) {
    console.log("✗ playwright: Chromium is not installed. Run: npx playwright install chromium webkit");
    return false;
  }
  const build = await run(["npx", "vite", "build"]);
  report("spa build", build);
  if (!build.ok) return false;
  const projects = ["--project=desktop"];
  if (e2e.specs.some((spec) => OFFLINE_SPEC.test(spec))) {
    if (browsers.webkit) projects.push("--project=webkit-offline");
    else console.log("- webkit-offline: CI only here (WebKit is not installed; npx playwright install webkit)");
  }
  const env = browsers.chromiumPath ? { E2E_CHROMIUM_PATH: browsers.chromiumPath } : {};
  const result = await run(["npx", "playwright", "test", ...projects, "--pass-with-no-tests", "--reporter=line", ...e2e.specs], { env });
  report(`playwright (${e2e.specs.length} spec files)`, result);
  return result.ok;
}

// --- CLI ----------------------------------------------------------------------

async function main(argv) {
  const flag = (name) => argv.includes(name);
  const baseAt = argv.indexOf("--base");
  const base = baseAt >= 0 ? argv[baseAt + 1] : "origin/main";
  const changed = localChanges(base);
  const { checks, e2e: selected, plan: result } = verifyPlan(changed, { tests: readTests(), map: readMap(), specs: listSpecs(), manifest: readManifest() });
  const specsAt = argv.indexOf("--specs");
  const e2e = specsAt >= 0 ? { specs: argv.slice(specsAt + 1), note: "chosen with --specs" } : selected;
  const e2eOnly = flag("--e2e-only");
  const withE2e = !flag("--no-e2e");
  console.log(`verify: ${changed.length} changed files vs ${base}; vitest ${result.unit}, playwright ${result.e2e.mode}`);
  if (flag("--list")) {
    for (const check of checks) console.log(`  ${check.name}: ${check.cmd ? check.cmd.join(" ") : "regenerate and compare"}`);
    console.log(`  playwright: ${e2e.specs.length ? e2e.specs.join(" ") : `skipped (${e2e.note})`}`);
    return 0;
  }
  const failed = [];
  const print = treeFingerprint(base);
  const force = flag("--force");
  if (!e2eOnly && !force && alreadyPassed("checks", print)) {
    console.log("✓ static and unit checks: already passed on this tree");
  } else if (!e2eOnly) {
    const parallel = checks.filter((check) => check.group === "static");
    const results = await Promise.all(parallel.map(runCheck));
    parallel.forEach((check, i) => { report(check.name, results[i]); if (!results[i].ok) failed.push(check.name); });
    for (const check of checks.filter((check) => check.group !== "static")) {
      const outcome = await runCheck(check);
      report(check.name, outcome);
      if (!outcome.ok) failed.push(check.name);
    }
    if (!failed.length) markPassed("checks", print);
  }
  if (withE2e || e2eOnly) {
    if (failed.length) console.log("- playwright: not run, fix the failures above first");
    else if (specsAt < 0 && !force && alreadyPassed("e2e", print)) console.log("✓ playwright: already passed on this tree");
    else if (await runE2e(e2e)) { if (specsAt < 0) markPassed("e2e", print); }
    else failed.push("playwright");
  }
  console.log(failed.length ? `verify FAILED: ${failed.join(", ")}` : "verify passed");
  return failed.length ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (error) => {
    console.error(`verify crashed: ${error.stack ?? error}`);
    process.exit(1);
  });
}
