import type { JSONContent } from "@tiptap/core";

// FLOW-401 AC3: while editing, the document is saved on this device after each
// change, so closing the tab or a crash loses nothing; reopening the same
// version offers it back. A version is made only on Save. Kept per user,
// proposal and version; browser storage can be full or blocked, in which case
// nothing is kept.
export type LocalDraft = { savedAt: string; body: JSONContent; header: JSONContent; footer: JSONContent };

export const draftKey = (userId: string, proposalId: string, versionId: string) =>
  `flowbase.proposal-edit.${userId}.${proposalId}.${versionId}`;

export function readDraft(key: string): LocalDraft | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const draft = JSON.parse(raw) as LocalDraft;
    return draft && typeof draft.savedAt === "string" && draft.body ? draft : null;
  } catch {
    return null;
  }
}

export function writeDraft(key: string, draft: Omit<LocalDraft, "savedAt">, now = new Date()) {
  try {
    localStorage.setItem(key, JSON.stringify({ ...draft, savedAt: now.toISOString() }));
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* nothing kept */
  }
}
