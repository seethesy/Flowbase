// FLOW-494: writes one machine-readable duration record per Playwright run, so
// e2e shards can be balanced by time (scripts/e2e-timings.mjs aggregates them).
// It runs next to the `github` reporter in CI and changes nothing it prints.
// The record holds spec paths, test titles and numbers only.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, relative } from "node:path";
import type { FullResult, Reporter, Suite, TestCase } from "@playwright/test/reporter";

type Options = { outputFile?: string };
type Outcome = "passed" | "flaky" | "failed" | "skipped" | "notrun";

const seconds = (ms: number) => Math.round(ms) / 1000;
const number = (value: string | undefined) => (value && Number.isFinite(Number(value)) ? Number(value) : null);

function outcome(test: TestCase): Outcome {
  if (!test.results.length) return "notrun";
  const result = test.outcome();
  if (result === "expected") return "passed";
  if (result === "unexpected") return "failed";
  return result;
}

export default class TimingReporter implements Reporter {
  private suite: Suite | undefined;
  private readonly outputFile: string;

  constructor(options: Options = {}) {
    const shard = process.env.E2E_SHARD ?? "local";
    this.outputFile = options.outputFile ?? `e2e-timings/shard-${shard}.json`;
  }

  onBegin(_config: unknown, suite: Suite) {
    this.suite = suite;
  }

  onEnd(result: FullResult) {
    const files = new Map<string, { spec: string; tests: object[] }>();
    for (const test of this.suite?.allTests() ?? []) {
      const spec = relative(process.cwd(), test.location.file).replace(/\\/g, "/");
      const file = files.get(spec) ?? { spec, tests: [] };
      const last = test.results.at(-1);
      file.tests.push({
        title: test.titlePath().slice(3).join(" › "),
        // The final attempt: the passing one for a passed or flaky test.
        seconds: seconds(last?.duration ?? 0),
        attemptSeconds: seconds(test.results.reduce((sum, attempt) => sum + attempt.duration, 0)),
        retries: Math.max(0, test.results.length - 1),
        outcome: outcome(test),
      });
      files.set(spec, file);
    }
    const record = {
      version: 1,
      run: process.env.GITHUB_RUN_ID ?? null,
      attempt: number(process.env.GITHUB_RUN_ATTEMPT) ?? 1,
      mode: process.env.E2E_MODE ?? "local",
      shard: number(process.env.E2E_SHARD) ?? 1,
      shards: number(process.env.E2E_SHARD_TOTAL) ?? 1,
      predictedSeconds: number(process.env.E2E_PREDICTED_SECONDS),
      status: result.status,
      seconds: seconds(result.duration),
      files: [...files.values()].sort((a, b) => (a.spec < b.spec ? -1 : 1)),
    };
    mkdirSync(dirname(this.outputFile), { recursive: true });
    writeFileSync(this.outputFile, `${JSON.stringify(record, null, 1)}\n`);
  }

  printsToStdio() {
    return false;
  }
}
