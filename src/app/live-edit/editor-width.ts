import { useSyncExternalStore } from "react";

// The page editor needs its top bar, tool rail and 320px panels, so it opens
// only in a window at least this wide (phones and portrait tablets can't edit
// pages). One constant: the Edit page button, the gate in setEditing and the
// "needs a wider window" bar all read it.
export const EDITOR_MIN_WIDTH = 1024;
export const EDITOR_WIDTH_QUERY = `(min-width: ${EDITOR_MIN_WIDTH}px)`;

export const editorFitsWidth = (width: number) => width >= EDITOR_MIN_WIDTH;

const query = () => (typeof window !== "undefined" && typeof window.matchMedia === "function"
  ? window.matchMedia(EDITOR_WIDTH_QUERY) : null);
const subscribe = (change: () => void) => {
  const media = query();
  media?.addEventListener("change", change);
  return () => media?.removeEventListener("change", change);
};
// No matchMedia (server, old test DOMs): assume a desktop window.
export const editorFitsWindow = () => query()?.matches ?? true;

// True while the window is wide enough for the page editor.
export function useEditorFits(): boolean {
  return useSyncExternalStore(subscribe, editorFitsWindow, () => true);
}
