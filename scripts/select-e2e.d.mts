import type { TimingManifest } from "./e2e-shards.mjs";
export type AreaMap = {
  smoke: string[];
  core: string[];
  skip: string[];
  full: string[];
  areas: Record<string, { paths: string[]; specs: string[] }>;
};
export type ShardEntry = { shard: number; specs: string; predicted: number };
export type Selection = { mode: "skip" | "selected" | "full"; specs: string[]; shards: ShardEntry[] };
export const FULL_SHARDS: number;
export const TARGET_SHARD_SECONDS: number;
export function shardCount(seconds: number): number;
export function shardMatrix(specs: string[], count: number, manifest: TimingManifest): ShardEntry[];
export function fullSuite(specs: string[], manifest: TimingManifest): Selection;
export function globToRegExp(glob: string): RegExp;
export function listSpecs(root?: string): string[];
export function selectSpecs(changed: string[], map: AreaMap, options: { draft: boolean; specs: string[]; manifest: TimingManifest }): Selection;
export function readMap(root?: string): AreaMap;
