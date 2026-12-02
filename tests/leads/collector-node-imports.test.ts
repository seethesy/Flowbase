// @vitest-environment node
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

// The ops workflow runs the collector with plain Node (`node collector/src/main.ts`),
// which strips types but resolves imports exactly as written: an import without its
// `.ts` extension fails with ERR_MODULE_NOT_FOUND. Vite and Vitest resolve those
// imports, so the other collector tests can't catch it. This loads every module
// main.ts imports (not main.ts itself, which would start a run) in a real Node process.
const entries = [
  "./collector/src/config.ts",
  "./collector/src/email/gmail.ts",
  "./collector/src/email/parse.ts",
  "./collector/src/email/run.ts",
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

  // The whole entry point, as the ops workflow starts it, with no collector
  // settings: it must fail at once, naming everything left to set, before it
  // opens a browser or calls the Worker.
  it("starts main.ts and reports every missing setting at once", () => {
    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        ([name]) => !/^(COLLECTOR_|FLOWBASE_URL$|INGEST_TOKEN_LEADS$)/.test(name),
      ),
    );
    const result = spawnSync(
      process.execPath,
      ["--experimental-strip-types", "--no-warnings", "collector/src/main.ts", "--any-time"],
      { cwd: process.cwd(), encoding: "utf8", timeout: 30_000, env },
    );
    expect(result.status).toBe(1);
    const failure = JSON.parse(result.stderr.trim().split(/\r?\n/).at(-1) ?? "{}");
    expect(failure).toMatchObject({
      event: "collector_failed",
      problems: [
        "INGEST_TOKEN_LEADS is not set.",
        expect.stringContaining("No lead source is enabled."),
      ],
    });
  });
});
