export const ENTRY_DIR: string;
export const SKIP_LABEL: string;
export function isEntryFile(file: string): boolean;
export function needsEntry(files: string[]): boolean;
export function judge(
  files: { filename: string; status: string }[],
  labels: string[],
): { ok: boolean; message: string; entryFiles: string[] };
