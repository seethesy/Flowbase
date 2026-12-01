// @vitest-environment node
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

// The ops workflow runs the collector with plain Node (`node collector/src/main.ts`),
// which strips types but resolves imports exactly as written: an import without its
// `.ts` extension fails with ERR_MODULE_NOT_FOUND. Vite and Vitest resolve those
// imports, so the other collector tests can't catch it. This loads every module
// main.ts imports (not main.ts itself, which would start a run) in a real Node process.
const entries = [
  "./collector/src/ingest.ts",
  "./collector/src/run.ts",
  "./collector/src/sites/index.ts",
  "./collector/src/state.ts",
  "./collector/src/window.ts",
  "./shared/collector.ts",
];

describe("collector under plain Node", () => {
  it("loads every module the entry point imports", () => {
    const script = `for (const path of ${JSON.stringify(entries)}) await import(path);`;
    const result = spawnSync(
      process.execPath,
      ["--experimental-strip-types", "--no-warnings", "--input-type=module", "-e", script],
      { cwd: process.cwd(), encoding: "utf8", timeout: 30_000 },
    );
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
  });
});
