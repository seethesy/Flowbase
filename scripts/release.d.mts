export const ENTRY_DIR: string;
export const CHANGELOG: string;
export function readUnreleased(root?: string): { files: string[]; entries: unknown[] };
export function release(options: { bump: string; date: string; root?: string }): { version: string; entries: number };
