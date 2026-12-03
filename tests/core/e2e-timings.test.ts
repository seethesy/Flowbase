import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { TestTiming, TimingRecord } from "../../scripts/e2e-timings.mjs";
import { formatSummary, groupRuns, median, readRecords, summarize } from "../../scripts/e2e-timings.mjs";
import TimingReporter from "../e2e/timing-reporter";

// FLOW-494: per-spec durations from synthetic shard records (invented specs and numbers).
const test = (seconds: number, outcome: TestTiming["outcome"] = "passed", retries = 0): TestTiming => ({
  title: "a test", seconds, attemptSeconds: seconds * (retries + 1), retries, outcome,
});
const record = (run: string, shard: number, files: Record<string, TestTiming[]>, extra: Partial<TimingRecord> = {}): TimingRecord => ({
  version: 1, run, attempt: 1, mode: "full", shard, shards: 2, predictedSeconds: null, status: "passed",
  seconds: Object.values(files).flat().reduce((sum, t) => sum + t.attemptSeconds, 0) + 4,
  files: Object.entries(files).map(([spec, tests]) => ({ spec, tests })),
  ...extra,
});
const fullRun = (run: string, scale: number) => [
  record(run, 1, { "tests/e2e/a.spec.ts": [test(10 * scale), test(5 * scale)], "tests/e2e/b.spec.ts": [test(20 * scale)] }),
  record(run, 2, { "tests/e2e/c.spec.ts": [test(30 * scale)] }),
];

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), "e2e-timings-"));
  dirs.push(dir);
  return dir;
};

describe("summary", () => {
  it("gives one row per spec with the median across runs (AC2)", () => {
    const summary = summarize([...fullRun("100", 1), ...fullRun("101", 2), ...fullRun("102", 3)]);
    expect(summary.rows.map((row) => [row.spec, row.runs, row.medianSeconds])).toEqual([
      ["tests/e2e/a.spec.ts", 3, 30],
      ["tests/e2e/b.spec.ts", 3, 40],
      ["tests/e2e/c.spec.ts", 3, 60],
    ]);
    expect(summary.totalSeconds).toBe(130);
  });

  it("keeps the spec total within 5% of the shards' Playwright time (AC2)", () => {
    const [run] = summarize(fullRun("100", 10)).runs;
    expect(Math.abs(run.specSeconds - run.playwrightSeconds) / run.playwrightSeconds).toBeLessThan(0.05);
  });

  it("counts a retried test once, flagged as flaky, with its passing attempt (AC3)", () => {
    const records = [
      record("100", 1, { "tests/e2e/a.spec.ts": [test(10, "flaky", 1), test(10)] }),
      record("100", 2, { "tests/e2e/c.spec.ts": [test(10)] }),
    ];
    const [a] = summarize(records).rows;
    expect(a).toMatchObject({ spec: "tests/e2e/a.spec.ts", medianSeconds: 20, flaky: 1, retryRate: 0.5 });
  });

  it("ignores selected and incomplete runs when asked for a full-suite summary (AC4)", () => {
    const records = [
      ...fullRun("100", 1),
      record("101", 1, { "tests/e2e/a.spec.ts": [test(99)] }, { mode: "selected", shards: 1 }),
      fullRun("102", 1)[0], // shard 2 missing
      ...fullRun("103", 1).map((r, i) => (i ? { ...r, files: [{ spec: "tests/e2e/c.spec.ts", tests: [test(0, "notrun")] }] } : r)),
    ];
    expect(groupRuns(records).map((run) => [run.id, run.full])).toEqual([
      ["100-1", true], ["101-1", false], ["102-1", false], ["103-1", false],
    ]);
    const full = summarize(records, { full: true });
    expect(full.runs.map((run) => run.id)).toEqual(["100-1"]);
    expect(full.ignored).toEqual(["101-1", "102-1", "103-1"]);
    expect(full.rows.find((row) => row.spec === "tests/e2e/a.spec.ts")?.medianSeconds).toBe(15);
    expect(summarize(records).runs).toHaveLength(4);
  });

  it("counts a shard downloaded twice once", () => {
    expect(groupRuns([...fullRun("100", 1), fullRun("100", 1)[0]])[0].records).toHaveLength(2);
  });

  it("reads records from nested artifact folders and skips other JSON", () => {
    const dir = tempDir();
    mkdirSync(join(dir, "e2e-timings-100-1-1"));
    writeFileSync(join(dir, "e2e-timings-100-1-1", "shard-1.json"), JSON.stringify(fullRun("100", 1)[0]));
    writeFileSync(join(dir, "other.json"), JSON.stringify({ hello: 1 }));
    expect(readRecords([dir])).toHaveLength(1);
    expect(formatSummary(summarize(readRecords([dir])))).toContain("tests/e2e/a.spec.ts\t1\t15.0\t0.000");
  });

  it("takes the middle of an even list", () => {
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBe(0);
  });
});

describe("timing reporter", () => {
  const fakeTest = (file: string, title: string, durations: number[], outcome: string) => ({
    location: { file: join(process.cwd(), file) },
    titlePath: () => ["", "desktop", file.split("/").at(-1), title],
    results: durations.map((duration) => ({ duration })),
    outcome: () => outcome,
  });

  it("writes one entry per test with its final attempt and retries (AC1, AC3)", () => {
    const outputFile = join(tempDir(), "shard.json");
    const reporter = new TimingReporter({ outputFile });
    const tests = [
      fakeTest("tests/e2e/b.spec.ts", "retried", [4000, 2500], "flaky"),
      fakeTest("tests/e2e/a.spec.ts", "plain", [1234], "expected"),
      fakeTest("tests/e2e/a.spec.ts", "never ran", [], "skipped"),
    ];
    reporter.onBegin({}, { allTests: () => tests } as never);
    reporter.onEnd({ status: "passed", startTime: new Date(), duration: 9000 });
    const written = JSON.parse(readFileSync(outputFile, "utf8"));
    expect(written.seconds).toBe(9);
    expect(written.files).toEqual([
      { spec: "tests/e2e/a.spec.ts", tests: [
        { title: "plain", seconds: 1.234, attemptSeconds: 1.234, retries: 0, outcome: "passed" },
        { title: "never ran", seconds: 0, attemptSeconds: 0, retries: 0, outcome: "notrun" },
      ] },
      { spec: "tests/e2e/b.spec.ts", tests: [
        { title: "retried", seconds: 2.5, attemptSeconds: 6.5, retries: 1, outcome: "flaky" },
      ] },
    ]);
  });
});
