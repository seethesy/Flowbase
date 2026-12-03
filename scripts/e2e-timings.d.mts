export type TestTiming = {
  title: string;
  seconds: number;
  attemptSeconds: number;
  retries: number;
  outcome: "passed" | "flaky" | "failed" | "skipped" | "notrun";
};
export type TimingRecord = {
  version: 1;
  run: string | null;
  attempt: number;
  mode: string;
  shard: number;
  shards: number;
  predictedSeconds: number | null;
  status: string;
  seconds: number;
  files: { spec: string; tests: TestTiming[] }[];
};
export type Run = { id: string; mode: string; shards: number; records: TimingRecord[]; full: boolean };
export type FileStat = { seconds: number; tests: number; retries: number; flaky: number; failed: number };
export type SummaryRow = {
  spec: string;
  runs: number;
  medianSeconds: number;
  retryRate: number;
  flaky: number;
  failed: number;
};
export type Summary = {
  runs: { id: string; full: boolean; shards: number; playwrightSeconds: number; specSeconds: number }[];
  ignored: string[];
  rows: SummaryRow[];
  totalSeconds: number;
};
export function median(values: number[]): number;
export function readRecords(paths: string[]): TimingRecord[];
export function groupRuns(records: TimingRecord[]): Run[];
export function fileStats(run: Run): Map<string, FileStat>;
export function summarize(records: TimingRecord[], options?: { full?: boolean }): Summary;
export function formatSummary(summary: Summary): string;
export type Manifest = { $comment: string; runs: string[]; seconds: Record<string, number> };
export function buildManifest(records: TimingRecord[]): Manifest | null;
export function manifestText(manifest: Manifest): string;
export function writeManifest(manifest: Manifest, root?: string): boolean;
export function saveManifest(records: TimingRecord[], root?: string): boolean;
