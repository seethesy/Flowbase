import type { TimingManifest } from "./e2e-shards.mjs";
import type { AreaMap, Selection } from "./select-e2e.mjs";
import type { Plan, TestSource } from "./select-tests.mjs";
export type Check = { name: string; group: "static" | "unit"; cmd?: string[]; kind?: "manifest" };
export type LocalSpecs = { specs: string[]; note: string };
export const START_POSTGRES: string;
export function localChanges(base?: string): string[];
export function localSpecs(selection: Selection, specs: string[], map: AreaMap, changed?: string[]): LocalSpecs;
export function verifyPlan(
  changed: string[],
  options: { tests: TestSource[]; map: AreaMap; specs: string[]; manifest: TimingManifest; exists?: (file: string) => boolean },
): { plan: Plan; checks: Check[]; e2e: LocalSpecs };
export function findBrowsers(
  root?: string,
  wanted?: { name: string; revision: string }[],
): { chromium: boolean; chromiumPath: string | null; webkit: boolean };
export const DEFAULT_DATABASE_URL: string;
export function treeFingerprint(base?: string): string;
