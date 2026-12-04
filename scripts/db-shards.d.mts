import type { Split, TimingManifest } from "./e2e-shards.mjs";
export const DB_MANIFEST: string;
export function listDbTests(root?: string): string[];
export function readDbManifest(root?: string): TimingManifest;
export function splitDbTests(count: number, files?: string[], manifest?: TimingManifest): Split;
