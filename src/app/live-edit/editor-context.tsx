import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { useLiveEdit } from "../copy";
import type { GridDoc, GridResult, Names, Slot } from "../../../shared/page-grid";

// The Workspace Builder's editor state (FLOW-455), shared by the editor shell
// (top bar, tool rail, panels, breadcrumb, inspector) and the grids being
// edited on the page: what is selected, which grids are on screen (the Grid
// panel edits one of them, FLOW-458), the Admin's panel and grid preferences
// (remembered per Admin on this device), and the status line. Small and
// always loaded; the shell itself loads only when an Admin edits.

// A button of the selection's mini toolbar.
export type MiniAction = {
  id: string;
  label: string;
  // Its accessible name, e.g. "Hide Event details".
  name: string;
  icon?: ReactNode;
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  // Pointer down starts a drag (Move).
  onPointerDown?: (event: PointerEvent<HTMLButtonElement>) => void;
  // Why it can't be used now; the button shows disabled with this reason.
  disabled?: string;
  pressed?: boolean;
  danger?: boolean;
};
// What can be selected (FLOW-455, FLOW-480): page blocks and card boxes on a
// grid, a row of a grid (Esc from a block), an empty cell, and the elements
// inside a block: headings and static text, buttons (row items), filter bars
// and layout-aware tables.
export type SelectionKind = "block" | "box" | "row" | "cell" | "heading" | "text" | "button" | "filters" | "table";
// The kinds whose settings show in the inspector (a row and a cell have none).
export const inspectable = (kind: SelectionKind | undefined) => Boolean(kind && kind !== "row" && kind !== "cell");
export type Selection = {
  // Unique on the page: "block:<page>:<id>", "box:<card>:<id>", "cell:<grid>:<slot>",
  // "row:<grid>:<y>", "heading:<key>", "item:<row>:<id>", "filters:<key>", "table:<key>".
  key: string;
  kind: SelectionKind;
  label: string;
  // The breadcrumb, outermost first, without the page itself.
  crumbs: string[];
  // The grid it sits on, for the Grid panel; and its cell there.
  gridKey?: string;
  slot?: Slot;
  // Esc selects this.
  parent?: Selection | null;
  // Which of several elements drawn with one key was pressed (a table shown
  // twice on a page, FLOW-480): only that one shows its chrome.
  instance?: string;
};
// A grid on screen that the Grid panel can edit.
export type GridHandle = {
  key: string;
  label: string;
  // A page's own grid (not a card's, not nested in another grid's cell).
  main: boolean;
  doc: GridDoc;
  names: Names;
  // Applies a result at once (Undo takes it back, FLOW-455) or says why not.
  run: (result: GridResult<GridDoc>) => boolean;
  commit: (doc: GridDoc) => void;
  // FLOW-467: Ctrl/Cmd+A selects every element on it (grids that allow several).
  selectAll?: () => void;
};
export type PanelName = "add" | "structure" | "grid" | "menu" | "words" | "deleted";
export type Placement = "docked" | "floating" | "closed";
export type EditorPrefs = {
  panel: PanelName | null;
  panelMode: Exclude<Placement, "closed">;
  panelAt: { x: number; y: number };
  inspector: Placement;
  inspectorAt: { x: number; y: number };
  // FLOW-458: guides on the canvas, and snapping to cells while dragging.
  gridLines: boolean;
  snap: boolean;
};
export const defaultPrefs: EditorPrefs = {
  panel: null,
  panelMode: "docked",
  panelAt: { x: 120, y: 140 },
  inspector: "docked",
  inspectorAt: { x: 0, y: 140 },
  gridLines: true,
  snap: true,
};
// A range of cells picked on the canvas (Merge in the Grid panel).
export type CellPick = { gridKey: string; slot: Slot };

type Editor = {
  // The selected element; with several selected (FLOW-467), the last one picked.
  selection: Selection | null;
  // Selecting one element clears a multi-selection.
  select: (selection: Selection | null) => void;
  // FLOW-467: every selected element when two or more are, else empty. They
  // are on one grid; the first is the anchor (Same width, Same height).
  group: Selection[];
  // Shift-click: adds or removes an element. One on another grid, or of
  // another kind, starts a new selection.
  toggleSelect: (selection: Selection) => void;
  // Ctrl/Cmd+A: these elements, all selected.
  selectGroup: (selections: Selection[]) => void;
  pick: CellPick | null;
  setPick: (pick: CellPick | null) => void;
  grids: GridHandle[];
  registerGrid: (handle: GridHandle) => () => void;
  // A registered grid's contents changed: the Grid panel redraws.
  gridChanged: () => void;
  // The grid the Grid panel edits: the selection's, else the page's own.
  activeGrid: GridHandle | undefined;
  prefs: EditorPrefs;
  setPrefs: (change: Partial<EditorPrefs>) => void;
  message: { text: string; refused: boolean };
  announce: (text: string, refused?: boolean) => void;
  // Where the selected element's editor draws its inspector tabs (a portal
  // target the shell's inspector frame provides), and the tab shown.
  inspectorHost: HTMLElement | null;
  setInspectorHost: (element: HTMLElement | null) => void;
  inspectorTab: string;
  setInspectorTab: (tab: string) => void;
  // Opens the inspector (docked when it was closed) on one of its tabs: a mini
  // toolbar's Edit or Style.
  showInspector: (tab: string) => void;
};

const prefsKey = (userId: string | null) => `flowbase.editor-prefs.${userId ?? "anonymous"}`;
export function readPrefs(userId: string | null): EditorPrefs {
  try {
    const saved = JSON.parse(localStorage.getItem(prefsKey(userId)) ?? "null") as Partial<EditorPrefs> | null;
    return { ...defaultPrefs, ...(saved && typeof saved === "object" ? saved : {}) };
  } catch {
    return defaultPrefs;
  }
}
function writePrefs(userId: string | null, prefs: EditorPrefs) {
  try {
    localStorage.setItem(prefsKey(userId), JSON.stringify(prefs));
  } catch {
    // Private mode or full storage: the choice lasts for this visit.
  }
}

const EditorContext = createContext<Editor | null>(null);
export const useEditor = () => useContext(EditorContext);

export function EditorProvider({ userId, children }: { userId: string | null; children: ReactNode }) {
  const [selection, setSelection] = useState<Selection | null>(null);
  const [group, setGroup] = useState<Selection[]>([]);
  const [pick, setPick] = useState<CellPick | null>(null);
  const [prefs, setPrefsState] = useState(() => readPrefs(userId));
  const [message, setMessage] = useState({ text: "", refused: false });
  const [inspectorHost, setInspectorHost] = useState<HTMLElement | null>(null);
  const [inspectorTab, setInspectorTab] = useState("content");
  const handles = useRef(new Map<string, GridHandle>());
  const [version, setVersion] = useState(0);
  useEffect(() => setPrefsState(readPrefs(userId)), [userId]);
  // Each edit session starts with nothing selected: a selection left from the
  // last one would show its mini toolbar over the page.
  const { editing } = useLiveEdit();
  useEffect(() => {
    if (editing) return;
    setSelection(null);
    setGroup([]);
    setPick(null);
  }, [editing]);
  const setPrefs = useCallback(
    (change: Partial<EditorPrefs>) =>
      setPrefsState((current) => {
        const next = { ...current, ...change };
        writePrefs(userId, next);
        return next;
      }),
    [userId],
  );
  const registerGrid = useCallback((handle: GridHandle) => {
    handles.current.set(handle.key, handle);
    setVersion((v) => v + 1);
    return () => {
      if (handles.current.get(handle.key) === handle) handles.current.delete(handle.key);
      setVersion((v) => v + 1);
    };
  }, []);
  const select = useCallback((next: Selection | null) => {
    setSelection(next);
    setGroup([]);
    if (next?.kind !== "cell") setPick(null);
  }, []);
  const selectGroup = useCallback((list: Selection[]) => {
    setPick(null);
    if (list.length < 2) {
      setGroup([]);
      setSelection(list[0] ?? null);
      return;
    }
    setGroup(list);
    setSelection(list[list.length - 1]);
  }, []);
  const groupRef = useRef<{ selection: Selection | null; group: Selection[] }>({ selection: null, group: [] });
  groupRef.current = { selection, group };
  const toggleSelect = useCallback((next: Selection) => {
    const { selection: current, group: members } = groupRef.current;
    const together = (a: Selection, b: Selection) => a.gridKey !== undefined && a.gridKey === b.gridKey && a.kind === b.kind;
    if (!current || !together(current, next)) {
      setSelection(next);
      setGroup([]);
      setPick(null);
      return;
    }
    const list = members.length ? members : [current];
    selectGroup(list.some((each) => each.key === next.key) ? list.filter((each) => each.key !== next.key) : [...list, next]);
  }, [selectGroup]);
  const announce = useCallback((text: string, refused = false) =>
    setMessage((current) => (current.text === text && current.refused === refused ? current : { text, refused })), []);
  const gridChanged = useCallback(() => setVersion((v) => v + 1), []);
  const showInspector = useCallback(
    (tab: string) => {
      setInspectorTab(tab);
      setPrefsState((current) => {
        if (current.inspector !== "closed") return current;
        const next = { ...current, inspector: "docked" as const };
        writePrefs(userId, next);
        return next;
      });
    },
    [userId],
  );
  const value = useMemo<Editor>(() => {
    const grids = [...handles.current.values()];
    const activeGrid = grids.find((grid) => grid.key === (pick?.gridKey ?? selection?.gridKey)) ?? grids.find((grid) => grid.main) ?? grids[0];
    return {
      selection, select, group, toggleSelect, selectGroup, pick, setPick, grids, registerGrid, gridChanged, activeGrid, prefs, setPrefs, message, announce,
      inspectorHost, setInspectorHost, inspectorTab, setInspectorTab, showInspector,
    };
    // version stands for the registered grids.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection, select, group, toggleSelect, selectGroup, pick, registerGrid, gridChanged, prefs, setPrefs, message, announce, version, inspectorHost, inspectorTab, showInspector]);
  return <EditorContext.Provider value={value}>{children}</EditorContext.Provider>;
}

// A grid editor's registration. The editor holds one stable entry per grid
// whose fields always read the editor's latest props, and the Grid panel is
// told to redraw only when the grid's contents change, so an editor that
// re-renders often (a new names function, a recomputed code default) never
// loops through the context.
export function useRegisterGrid(handle: GridHandle | null) {
  const editor = useEditor();
  const register = editor?.registerGrid;
  const bump = editor?.gridChanged;
  const latest = useRef(handle);
  latest.current = handle;
  const key = handle?.key;
  useEffect(() => {
    if (!key || !register) return;
    const read = () => latest.current!;
    const entry: GridHandle = {
      key,
      get label() { return read().label; },
      get main() { return read().main; },
      get doc() { return read().doc; },
      get names() { return read().names; },
      run: (result) => read().run(result),
      commit: (doc) => read().commit(doc),
      get selectAll() { return read().selectAll; },
    };
    return register(entry);
  }, [key, register]);
  const content = handle ? JSON.stringify(handle.doc.grid) + JSON.stringify(handle.doc.blocks.map((b) => [b.id, b.x, b.y, b.w, b.at, b.sub, b.hidden, b.deleted ? 1 : 0, b.removed])) : "";
  useEffect(() => {
    if (content) bump?.();
  }, [content, bump]);
}

// The element a nested grid sits in (a card's field grid inside a page block):
// its breadcrumb and selection, so the nested grid's selections continue the
// breadcrumb and Esc selects the card.
export const EditorOwner = createContext<{ crumbs: string[]; selection: Selection | null }>({ crumbs: [], selection: null });
export const useEditorOwner = () => useContext(EditorOwner);
