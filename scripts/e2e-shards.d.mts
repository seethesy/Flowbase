export type TimingManifest = { runs: string[]; seconds: Record<string, number> };
export type Shard = { shard: number; specs: string[]; seconds: number };
export type Split = { shards: Shard[]; median: number; missing: string[]; stale: string[]; oversized: string[] };
export const MANIFEST: string;
export const DEFAULT_SECONDS: number;
export function readManifest(root?: string): TimingManifest;
export function weigh(specs: string[], manifest: TimingManifest): {
  weights: Map<string, number>;
  median: number;
  missing: string[];
  stale: string[];
};
export function splitSpecs(specs: string[], count: number, manifest: TimingManifest): Split;
export function formatSplit(split: Split): string;
