import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { readManifest } from "../../scripts/e2e-shards.mjs";
import { isGitPush } from "../../scripts/pre-push-hook.mjs";
import { globToRegExp, listSpecs, readMap } from "../../scripts/select-e2e.mjs";
import { readTests } from "../../scripts/select-tests.mjs";
import { findBrowsers, verifyPlan } from "../../scripts/verify.mjs";

// FLOW-553 / FLOW-554: `npm run verify` runs what CI's affected tier would.
const map = readMap();
const specs = listSpecs();
const manifest = readManifest();
const tests = readTests();
const smoke = specs.filter((spec) => map.smoke.some((glob) => globToRegExp(glob).test(spec)));
const verify = (changed: string[]) => verifyPlan(changed, { tests, map, specs, manifest, exists: () => true });
const names = (changed: string[]) => verify(changed).checks.map((check) => check.name);

describe("verify plan (FLOW-553)", () => {
  it("runs the source-scanning design-token test for a stylesheet change without naming it (AC1)", () => {
    const { plan, checks } = verify(["src/features/tasks/tasks.css"]);
    expect(plan.unit).toBe("related");
    expect(plan.related).toContain("tests/core/design-tokens.test.ts");
    const vitest = checks.find((check) => check.name.startsWith("vitest (related"));
    expect(vitest?.cmd).toContain("tests/core/design-tokens.test.ts");
  });

  it("checks the live-edit manifest, typechecks and lints changed code (AC2)", () => {
    const { checks } = verify(["src/features/tasks/tasks.tsx"]);
    expect(checks.map((check) => check.name)).toEqual(
      expect.arrayContaining(["typecheck", "typecheck:worker", "migration drift", "live-edit keys manifest", "eslint"]),
    );
    expect(checks.find((check) => check.name === "live-edit keys manifest")?.kind).toBe("manifest");
    expect(checks.find((check) => check.name === "eslint")?.cmd).toContain("src/features/tasks/tasks.tsx");
  });

  it("runs only the docs link check on a docs-only branch (AC4)", () => {
    const { checks, e2e, plan } = verify(["docs/development.md", "README.md"]);
    expect(checks.map((check) => check.name)).toEqual(["docs links"]);
    expect(plan.unit).toBe("skip");
    expect(e2e.specs).toEqual([]);
  });

  it("runs every Vitest suite when shared test config changes, as CI does", () => {
    expect(names(["package.json"])).toEqual(expect.arrayContaining(["vitest (full)", "vitest worker (full)"]));
  });

  it("does not lint deleted files", () => {
    const { checks } = verifyPlan(["src/features/tasks/gone.tsx"], { tests, map, specs, manifest, exists: () => false });
    expect(checks.find((check) => check.name === "eslint")).toBeUndefined();
  });
});

describe("local Playwright selection (FLOW-554)", () => {
  it("runs the smoke specs plus the tasks specs for a tasks screen change, and nothing else (AC1)", () => {
    const { e2e } = verify(["src/features/tasks/task-table.tsx"]);
    const tasks = specs.filter((spec) => spec.startsWith("tests/e2e/tasks/"));
    expect(tasks.length).toBeGreaterThan(0);
    expect(e2e.specs).toEqual([...new Set([...smoke, ...tasks])].sort());
  });

  it("runs only the smoke specs locally when CI would run every spec", () => {
    const { e2e, plan } = verify(["src/components/shared/dialog.tsx"]);
    expect(plan.e2e.mode).toBe("full");
    expect(e2e.specs).toEqual(smoke);
    expect(e2e.note).toMatch(/full suite stays in CI/);
  });

  it("adds changed spec files to the smoke specs when CI would run every spec", () => {
    const { e2e } = verify(["playwright.config.ts", "tests/e2e/tasks/sops.spec.ts"]);
    expect(e2e.specs).toEqual([...smoke, "tests/e2e/tasks/sops.spec.ts"].sort());
  });
});

describe("browser lookup (FLOW-554)", () => {
  const root = mkdtempSync(join(tmpdir(), "verify-browsers-"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const install = (folder: string, binary?: string) => {
    mkdirSync(join(root, folder, binary ? join(binary, "..") : ""), { recursive: true });
    if (binary) writeFileSync(join(root, folder, binary), "");
  };
  const wanted = [
    { name: "chromium", revision: "1248" },
    { name: "webkit", revision: "2370" },
  ];

  it("falls back to the newest installed Chromium when the locked one is missing", () => {
    expect(findBrowsers(root, wanted)).toEqual({ chromium: false, chromiumPath: null, webkit: false });
    install("chromium-1200", "chrome-linux64/chrome");
    install("chromium-1243", "chrome-linux64/chrome");
    expect(findBrowsers(root, wanted)).toEqual({ chromium: true, chromiumPath: join(root, "chromium-1243/chrome-linux64/chrome"), webkit: false });
  });

  it("uses Playwright's own browsers when the locked revision is installed", () => {
    install("chromium-1248");
    install("webkit-2370");
    expect(findBrowsers(root, wanted)).toEqual({ chromium: true, chromiumPath: null, webkit: true });
  });
});

describe("pre-push hook (FLOW-553 AC3)", () => {
  it.each([
    "git push",
    "git push -u origin claude/FLOW-1-x",
    "git -C /repo push origin HEAD",
    "npm run verify && git push -u origin branch",
    "git commit -m 'x'; git push",
    "GIT_TRACE=1 git push",
  ])("checks %s", (command) => expect(isGitPush(command)).toBe(true));

  it.each([
    "git status",
    "git commit -m \"remember to git push\"",
    "echo git push",
    "git pushx",
    "gh api repos/o/r/pulls",
  ])("lets %s through", (command) => expect(isGitPush(command)).toBe(false));
});
