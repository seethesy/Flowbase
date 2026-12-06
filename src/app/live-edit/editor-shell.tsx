import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { useInRouterContext } from "react-router-dom";
import {
  ChevronDown,
  Grid3x3,
  LayoutList,
  Minus,
  PanelRight,
  PanelRightClose,
  Plus,
  Redo2,
  Trash2,
  Type,
  Undo2,
  X,
} from "lucide-react";
import { Button } from "../../components/ui/button";
import { Dropdown } from "../../components/ui/Dropdown";
import { RoundCheck } from "../../components/ui/round-check";
import { roles } from "../../../shared/access";
import { recordPages } from "../../../shared/layout";
import {
  getLine,
  type GridDoc,
  type GridLine,
  type LineRef,
  type Slot,
} from "../../../shared/page-grid";
import {
  addColumn,
  addRow,
  mergeCells,
  removeColumn,
  removeRow,
  setColumnShare,
  setLineHeight,
  splitIntoStack,
  unmergeRegion,
  unstack,
} from "../../../shared/page-grid-edit";
import { useQueryClient } from "@tanstack/react-query";
import type { SavedLayout } from "../../../shared/layout";
import { formatBusinessDateTime } from "../../../shared/time";
import { roleLabel } from "../../services/users";
import { appendOnOpen, draftKey, layoutQueryKey, layoutStyleProblems, layoutTitleProblems, pendingCount, pendingProblems, useLiveEdit } from "../copy";
import { usePermissions } from "../permissions";
import { changesText, draftChanges, navBase, readDraft, writeDraft, type DraftBases, type LiveEditDraft } from "./edit-draft";
import {
  clampDock,
  clampZoom,
  DOCK_MAX,
  DOCK_MIN,
  inspectable,
  useEditor,
  ZOOM_MAX,
  ZOOM_MIN,
  ZOOM_STEP,
  type EditorPrefs,
  type GridHandle,
  type PanelName,
} from "./editor-context";
import { setPageZoom } from "../../components/shared/screen-scale";
import { AddPanel, DeletedPanel, StructurePanel, useAddToPage } from "./editor-panels";
import { printable } from "./content-settings";
import { WordsPanel } from "./editor-words-menu";
import { changedPageCount, trackChangedPages, type ChangedPages } from "./edit-navigation";
import { PageMenu } from "./page-menu";
import { cellCrumb, contentHeight, pct, rowActions, rowElement } from "./grid-canvas";

// The Workspace Builder's editor shell (FLOW-455): while an Admin edits, the
// app's header becomes the editor's top bar (page name and scope, Undo, Redo,
// Preview as a role, Cancel, Save changes ▾) with the selection's breadcrumb
// under it; a tool rail on the left opens one panel at a time (docked,
// floating or closed, remembered per Admin on this device); the selected
// element's inspector floats or docks on the right. The Grid panel edits a
// grid's rows (FLOW-458); Add and Structure (FLOW-465) put elements on the
// page and list its tree; Deleted, Words and Menu (FLOW-466) bring back hidden
// and deleted elements, list the page's wording and arrange the sidebar. Edit
// chrome uses indigo; its wording isn't wrapped in <T>.
//
// FLOW-486 gives the page room: the app sidebar folds to its icons
// (AppShell.tsx), a docked panel and a docked inspector share one resizable
// dock on the right as tabs, and Ctrl/Cmd+\ (or Hide panels) hides the dock
// and floating panels. FLOW-490 lays the page out at the width staff see and
// scales it to fit beside the rail and dock (Fit, 100%, − and +).

const panels: { name: PanelName; label: string; icon: ReactNode }[] = [
  { name: "add", label: "Add", icon: <Plus size={18} aria-hidden="true" /> },
  { name: "structure", label: "Structure", icon: <LayoutList size={18} aria-hidden="true" /> },
  { name: "grid", label: "Grid", icon: <Grid3x3 size={18} aria-hidden="true" /> },
  { name: "words", label: "Words", icon: <Type size={18} aria-hidden="true" /> },
  { name: "deleted", label: "Deleted", icon: <Trash2 size={18} aria-hidden="true" /> },
];

// The record a record page's layout applies to (FLOW-455: "Applies to every event").
const recordNouns: Record<string, string> = {
  events: "event", clients: "client", venues: "venue", vendors: "vendor", staff: "staff member", inventory: "inventory item", proposals: "proposal",
};

const editable = (target: EventTarget | null) =>
  target instanceof HTMLElement && Boolean(target.closest("input, textarea, select, [contenteditable='true'], [contenteditable='plaintext-only']"));
// The words of the selected element (FLOW-525): its own wording, or its
// canvas text (a text block or box), not those of an element inside it.
function selectedWords(): HTMLElement | null {
  for (const element of document.querySelectorAll<HTMLElement>(".page-zoom [data-selected='true']")) {
    const words = [...element.querySelectorAll<HTMLElement>("[data-copy-id], textarea[data-edit-input]")].find(
      (candidate) => candidate.closest("[data-selected='true']") === element,
    );
    if (words) return words;
  }
  return null;
}

export default function EditorShell({ pageName }: { pageName: string }) {
  const live = useLiveEdit();
  const editor = useEditor();
  const addToPage = useAddToPage();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveMenu, setSaveMenu] = useState(false);
  const main = editor?.grids.find((grid) => grid.main);
  const pageKey = main?.key.replace(/^page:/, "");
  const record = pageKey ? recordPages[pageKey] : undefined;
  const count = pendingCount(live);
  // FLOW-538: changes stay staged while the Admin moves between pages.
  const pages = useChangedPages(live.staged, pageKey ?? pageName);
  const inRouter = useInRouterContext();
  const invalid = pendingProblems(live.pending).length > 0 || layoutStyleProblems(live.layoutPending).length > 0 || layoutTitleProblems(live.layoutPending).length > 0;
  const prefs = editor?.prefs;
  // The inspector frame's body is where the selected element's tabs draw.
  const setInspectorHost = editor?.setInspectorHost;
  const inspectorHost = useCallback((element: HTMLDivElement | null) => setInspectorHost?.(element), [setInspectorHost]);

  // Ctrl/Cmd+Z undoes, Ctrl/Cmd+Shift+Z (or Ctrl+Y) redoes, outside text
  // fields (they keep their own undo). Esc selects the selection's parent.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      // FLOW-486: Ctrl/Cmd+\ hides or shows the dock and floating panels.
      if (mod && (event.key === "\\" || event.code === "Backslash")) {
        event.preventDefault();
        editor?.setPanelsHidden(!editor.panelsHidden);
        return;
      }
      // FLOW-490: Ctrl/Cmd+0 returns the page to Fit.
      if (mod && !event.shiftKey && !event.altKey && (event.key === "0" || event.code === "Digit0" || event.code === "Numpad0")) {
        event.preventDefault();
        editor?.setPrefs({ zoom: "fit" });
        return;
      }
      if (mod && !editable(event.target) && (event.key === "z" || event.key === "Z" || event.key === "y")) {
        event.preventDefault();
        if (event.key === "y" || event.shiftKey) live.redo();
        else live.undo();
        return;
      }
      // FLOW-467: Ctrl/Cmd+A selects every element of the selection's grid (the page's own with nothing selected).
      if (mod && (event.key === "a" || event.key === "A") && !event.shiftKey && !editable(event.target) && editor) {
        const grid = editor.grids.find((each) => each.key === editor.selection?.gridKey) ?? (editor.selection ? undefined : editor.grids.find((each) => each.main));
        if (grid?.selectAll) {
          event.preventDefault();
          grid.selectAll();
        }
        return;
      }
      // FLOW-525: typing on a selected text opens its words with the key
      // added at the end (Q2 A); a stray key never replaces them.
      if (printable(event) && editor?.selection && !editable(event.target) && !document.querySelector("[role='dialog'][data-state='open'], .live-copy-editor")) {
        const words = selectedWords();
        if (words) {
          event.preventDefault();
          const open = new MouseEvent("dblclick", { bubbles: true });
          appendOnOpen.set(open, event.key);
          words.dispatchEvent(open);
          return;
        }
      }
      if (event.key === "Escape" && editor?.selection && !editable(event.target) && !document.querySelector("[role='dialog'][data-state='open'], .live-copy-editor")) {
        // Esc clears a multi-selection (FLOW-467); otherwise it selects the parent.
        editor.select(editor.group.length ? null : (editor.selection.parent ?? null));
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [live, editor]);
  // What shows where (FLOW-486): the open panel and the inspector, each docked
  // or floating; the docked ones share the dock, as tabs when both are there.
  // A docked inspector stays for the whole session (empty until something is
  // selected), so selecting never narrows the page under the pointer.
  const previewing = Boolean(live.previewRole);
  const hidden = Boolean(editor?.panelsHidden);
  const inspecting = inspectable(editor?.selection?.kind);
  const panelLabel = prefs?.panel ? (panels.find((panel) => panel.name === prefs.panel)?.label ?? "") : "";
  const panelOpen = Boolean(prefs?.panel) && !previewing && !hidden;
  const panelDocked = panelOpen && prefs?.panelMode === "docked";
  const inspectorOn = Boolean(prefs && prefs.inspector !== "closed") && !previewing && !hidden;
  const inspectorDocked = inspectorOn && prefs?.inspector === "docked";
  const inspectorFloats = inspectorOn && prefs?.inspector === "floating" && inspecting;
  const dockShown = panelDocked || inspectorDocked;
  const dockTab = panelDocked && inspectorDocked ? (editor?.dockTab ?? "panel") : panelDocked ? "panel" : "inspector";
  const [dockDraft, setDockDraft] = useState<number | null>(null);
  const dockWidth = dockDraft ?? prefs?.dockWidth ?? 320;
  useEffect(() => {
    document.body.classList.add("workspace-editing");
    document.body.classList.toggle("workspace-dock", dockShown);
    document.documentElement.style.setProperty("--editor-dock", `${dockWidth}px`);
    return () => {
      document.body.classList.remove("workspace-editing", "workspace-dock");
      document.documentElement.style.removeProperty("--editor-dock");
    };
  }, [dockShown, dockWidth]);
  const zoom = usePageZoom(prefs?.zoom ?? "fit", dockShown ? dockWidth : 0, `${dockShown}:${dockWidth}:${previewing}`);
  const zoomBy = useCallback(
    (direction: 1 | -1) => {
      const at = zoom.percent;
      const next = direction > 0 ? Math.floor(at / ZOOM_STEP) * ZOOM_STEP + ZOOM_STEP : Math.ceil(at / ZOOM_STEP) * ZOOM_STEP - ZOOM_STEP;
      editor?.setPrefs({ zoom: clampZoom(next) });
    },
    [zoom.percent, editor],
  );
  // Ctrl/Cmd+scroll zooms the page (FLOW-490), a step per notch.
  const wheel = useRef({ zoomBy, sum: 0 });
  wheel.current.zoomBy = zoomBy;
  useEffect(() => {
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      wheel.current.sum += event.deltaY;
      if (Math.abs(wheel.current.sum) < 40) return;
      const direction = wheel.current.sum < 0 ? 1 : -1;
      wheel.current.sum = 0;
      wheel.current.zoomBy(direction);
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => window.removeEventListener("wheel", onWheel);
  }, []);
  // A rail button opens its panel, or shows it when the dock is on the
  // Inspector tab or panels are hidden; pressed again, it closes the panel.
  const railPress = (name: PanelName) => {
    if (!editor || !prefs) return;
    const behind = prefs.panel === name && (hidden || (prefs.panelMode === "docked" && inspectorDocked && editor.dockTab === "inspector"));
    if (prefs.panel === name && !behind) {
      editor.setPrefs({ panel: null });
      return;
    }
    if (prefs.panel !== name) editor.setPrefs({ panel: name });
    editor.setDockTab("panel");
    editor.setPanelsHidden(false);
  };

  const draft = useEditDraft(pageName);

  const save = async (exit: boolean) => {
    setSaveMenu(false);
    setError("");
    setSaving(true);
    try {
      await live.save();
      if (exit) live.setEditing(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <header className="editor-top-bar" role="toolbar" aria-label="Page editor">
        <div className="editor-top-row">
          <div className="editor-page">
            {inRouter && <PageMenu onRefused={(text) => editor?.announce(text, true)} />}
            <strong className="editor-page-name">{pageName}</strong>
            {record && <span className="editor-scope">{`Applies to every ${recordNouns[record.source] ?? "record"}`}</span>}
          </div>
          <div className="editor-history">
            <button type="button" className="editor-icon-button" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!live.canUndo} onClick={live.undo}>
              <Undo2 size={16} aria-hidden="true" />
            </button>
            <button type="button" className="editor-icon-button" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!live.canRedo} onClick={live.redo}>
              <Redo2 size={16} aria-hidden="true" />
            </button>
          </div>
          <label className="editor-preview">
            <span>Preview as</span>
            <Dropdown aria-label="Preview as" value={live.previewRole ?? ""} onChange={(event) => live.setPreviewRole(event.target.value || null)}>
              <option value="">Editing (you)</option>
              {roles.map((role) => (
                <option key={role} value={role}>
                  {roleLabel(role)}
                </option>
              ))}
            </Dropdown>
          </label>
          {live.previewRole && (
            <Button variant="outline" onClick={() => live.setPreviewRole(null)}>
              Back to editing
            </Button>
          )}
          <p className={`editor-status${editor?.message.refused ? " is-refused" : ""}`} role="status" aria-live="polite">
            {editor?.message.text}
          </p>
          {count > 0 && <span className="editor-unsaved">{pages > 1 ? `${pages} pages changed` : changesText(count)}</span>}
          {error && (
            <span role="alert" className="error-message">
              {error}
            </span>
          )}
          {prefs && (
            <div className="editor-zoom" role="group" aria-label="Zoom">
              <button type="button" className="editor-zoom-button" aria-pressed={prefs.zoom === "fit"} title="Fit the page to the space (Ctrl+0)" onClick={() => editor?.setPrefs({ zoom: "fit" })}>
                Fit
              </button>
              <button type="button" className="editor-zoom-button" aria-pressed={prefs.zoom === 100} title="Actual size" onClick={() => editor?.setPrefs({ zoom: 100 })}>
                100%
              </button>
              <button type="button" className="editor-icon-button" aria-label="Zoom out" title="Zoom out (Ctrl+scroll)" disabled={zoom.percent <= ZOOM_MIN} onClick={() => zoomBy(-1)}>
                <Minus size={14} aria-hidden="true" />
              </button>
              {/* Not an <output>: the top bar's one status line is the editor's messages. */}
              <span className="editor-zoom-level" aria-label="Zoom level">{`${zoom.percent}%`}</span>
              <button type="button" className="editor-icon-button" aria-label="Zoom in" title="Zoom in (Ctrl+scroll)" disabled={zoom.percent >= ZOOM_MAX} onClick={() => zoomBy(1)}>
                <Plus size={14} aria-hidden="true" />
              </button>
            </div>
          )}
          {!previewing && (
            <button
              type="button"
              className="editor-icon-button"
              aria-label="Hide panels"
              aria-pressed={hidden}
              title={hidden ? "Show panels (Ctrl+\\)" : "Hide panels (Ctrl+\\)"}
              onClick={() => editor?.setPanelsHidden(!hidden)}
            >
              <PanelRightClose size={16} aria-hidden="true" />
            </button>
          )}
          {prefs?.inspector === "closed" && (
            <button type="button" className="editor-icon-button" aria-label="Open inspector" title="Open inspector" onClick={() => editor?.setPrefs({ inspector: "docked" })}>
              <PanelRight size={16} aria-hidden="true" />
            </button>
          )}
          <Button
            variant="outline"
            onClick={() => {
              setError("");
              live.cancel();
            }}
          >
            Cancel
          </Button>
          <div className="editor-save">
            <Button
              aria-haspopup="menu"
              aria-expanded={saveMenu}
              disabled={!count || invalid || saving}
              onClick={() => setSaveMenu(!saveMenu)}
            >
              {saving ? "Saving…" : "Save changes"}
              <ChevronDown size={14} aria-hidden="true" />
            </Button>
            {saveMenu && (
              <div className="editor-save-menu" role="menu" aria-label="Save changes">
                <button type="button" role="menuitem" onClick={() => void save(false)}>
                  Save and keep editing
                </button>
                <button type="button" role="menuitem" onClick={() => void save(true)}>
                  Save and exit
                </button>
              </div>
            )}
          </div>
        </div>
        {draft.offer && (
          <div className="editor-draft" role="region" aria-label="Unsaved changes">
            <p>
              {`You have ${changesText(pendingCount(draft.offer.draft.staged))} from ${formatBusinessDateTime(new Date(draft.offer.draft.savedAt))}.`}
              {draft.offer.changes === null
                ? " Checking what changed since…"
                : draft.offer.changes.length > 0 && ` Saved by someone else since then: ${draft.offer.changes.join(", ")}. Picked up, ${draft.offer.changes.length > 1 ? "they are" : "it is"} marked "Check before saving".`}
            </p>
            <Button onClick={draft.pickUp}>Pick up where I left off</Button>
            <Button variant="outline" onClick={draft.throwAway}>
              Throw them away
            </Button>
          </div>
        )}
        {draft.check.length > 0 && (
          <p className="editor-check" role="note">
            {`Check before saving: ${draft.check.join(", ")} changed since your unsaved edits were made.`}
          </p>
        )}
        <nav className="editor-breadcrumb" aria-label="Selection">
          <span className="editor-crumb">{pageName}</span>
          {(editor?.group.length ? [`${editor.group.length} selected`] : (editor?.selection?.crumbs ?? [])).map((crumb, index) => (
            <span className="editor-crumb" key={`${index}:${crumb}`}>
              <span className="editor-crumb-separator" aria-hidden="true">›</span>
              {crumb}
            </span>
          ))}
        </nav>
      </header>
      {!previewing && prefs && (
        <>
          <nav className="editor-rail" aria-label="Editor tools">
            {panels.map((panel) => (
              <button
                key={panel.name}
                type="button"
                className="editor-rail-button"
                aria-pressed={prefs.panel === panel.name}
                onClick={() => railPress(panel.name)}
              >
                {panel.icon}
                <span>{panel.label}</span>
              </button>
            ))}
          </nav>
          {dockShown && (
            <div className="editor-dock" role="region" aria-label="Editor dock">
              <DockResize
                width={dockWidth}
                onDraft={setDockDraft}
                onDone={(width) => {
                  setDockDraft(null);
                  editor?.setPrefs({ dockWidth: width });
                }}
              />
              {panelDocked && inspectorDocked && (
                <div className="editor-dock-tabs" role="tablist" aria-label="Dock tabs">
                  <button type="button" role="tab" className="editor-dock-tab" aria-selected={dockTab === "panel"} onClick={() => editor?.setDockTab("panel")}>
                    {panelLabel}
                  </button>
                  <button type="button" role="tab" className="editor-dock-tab" aria-selected={dockTab === "inspector"} onClick={() => editor?.setDockTab("inspector")}>
                    Inspector
                  </button>
                </div>
              )}
              {panelDocked && panelFrame(prefs, "docked", dockTab !== "panel")}
              {inspectorDocked && inspectorFrame(prefs, "docked", dockTab !== "inspector")}
            </div>
          )}
          {panelOpen && prefs.panelMode === "floating" && panelFrame(prefs, "floating", false)}
          {inspectorFloats && inspectorFrame(prefs, "floating", false)}
        </>
      )}
    </>
  );

  function panelFrame(prefs: EditorPrefs, mode: "docked" | "floating", behind: boolean) {
    return (
      <Floating
        className="editor-panel"
        label={`${panelLabel} panel`}
        title={panelLabel}
        mode={mode}
        hidden={behind}
        at={prefs.panelAt}
        onMode={(panelMode) => editor?.setPrefs({ panelMode })}
        onMove={(panelAt) => editor?.setPrefs({ panelAt })}
        onClose={() => editor?.setPrefs({ panel: null })}
      >
        {prefs.panel === "grid" ? (
          <GridPanel />
        ) : prefs.panel === "add" ? (
          <AddPanel pageName={pageName} toPage={addToPage} />
        ) : prefs.panel === "structure" ? (
          <StructurePanel />
        ) : prefs.panel === "deleted" ? (
          <DeletedPanel />
        ) : (
          <WordsPanel />
        )}
      </Floating>
    );
  }

  function inspectorFrame(prefs: EditorPrefs, mode: "docked" | "floating", behind: boolean) {
    return (
      <Floating
        className="editor-inspector"
        label="Inspector"
        title={editor?.group.length ? `${editor.group.length} selected` : inspecting ? editor!.selection!.label : "Inspector"}
        mode={mode}
        hidden={behind}
        at={prefs.inspectorAt}
        side="right"
        onMode={(inspector) => editor?.setPrefs({ inspector })}
        onMove={(inspectorAt) => editor?.setPrefs({ inspectorAt })}
        onClose={() => {
          editor?.setPrefs({ inspector: "closed" });
          editor?.setDockTab("panel");
        }}
      >
        {!inspecting && <p className="muted editor-inspector-empty">Select a card, a box, a heading, a button, a filter bar or a table to see its settings.</p>}
        <div ref={inspectorHost} />
      </Floating>
    );
  }
}

// FLOW-538: how many pages the staged changes were made on.
function useChangedPages(staged: Parameters<typeof trackChangedPages>[1], page: string) {
  const [pages, setPages] = useState<ChangedPages>({});
  useEffect(() => setPages((previous) => trackChangedPages(previous, staged, page)), [staged, page]);
  return changedPageCount(pages);
}

// The dock's inner edge (FLOW-486): drag it, or focus it and press the arrow
// keys, to resize the dock within DOCK_MIN–DOCK_MAX px. The width is kept with
// the Admin's other editor preferences on this device.
function DockResize({ width, onDraft, onDone }: { width: number; onDraft: (width: number | null) => void; onDone: (width: number) => void }) {
  const start = useRef<{ x: number; width: number } | null>(null);
  const widthAt = (clientX: number) => clampDock(start.current!.width - (clientX - start.current!.x));
  return (
    <div
      className="editor-dock-resize"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize dock"
      aria-valuemin={DOCK_MIN}
      aria-valuemax={DOCK_MAX}
      aria-valuenow={width}
      tabIndex={0}
      title="Drag to resize"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture?.(event.pointerId);
        start.current = { x: event.clientX, width };
      }}
      onPointerMove={(event) => {
        if (start.current) onDraft(widthAt(event.clientX));
      }}
      onPointerUp={(event) => {
        if (!start.current) return;
        const next = widthAt(event.clientX);
        start.current = null;
        onDone(next);
      }}
      onPointerCancel={() => {
        start.current = null;
        onDraft(null);
      }}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 48 : 16;
        const change = event.key === "ArrowLeft" ? step : event.key === "ArrowRight" ? -step : 0;
        if (!change) return;
        event.preventDefault();
        onDone(clampDock(width + change));
      }}
    />
  );
}

// FLOW-490: while editing, the page's content (`.page-zoom`, AppShell.tsx) is
// laid out at its reference width, the width it has outside live edit on this
// screen (the viewport less the Admin's normal sidebar), and scaled to the
// chosen zoom; Fit scales it to the space beside the rail and dock. Rows are
// layout px (FLOW-528), scaled with the rest. The page's flow height and
// the sideways scroll at a zoom wider than the space follow the scale.
const SIDEBAR_OPEN = 240;
const SIDEBAR_FOLDED = 68;
const PHONE = 768;
function usePageZoom(choice: "fit" | number, dock: number, layoutKey: string) {
  const [space, setSpace] = useState({ reference: 0, available: 0 });
  useLayoutEffect(() => {
    const main = document.getElementById("main-content");
    if (!main) return;
    const read = () => {
      const style = getComputedStyle(main);
      const padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
      const viewport = document.documentElement.clientWidth;
      const normal = document.querySelector<HTMLElement>(".app-shell")?.dataset.sidebar === "collapsed" ? SIDEBAR_FOLDED : SIDEBAR_OPEN;
      // The page's own cap (max-width) applies outside live edit too.
      const cap = parseFloat(style.maxWidth);
      const outside = viewport - (viewport < PHONE ? 0 : normal);
      const reference = Math.max(0, (Number.isFinite(cap) ? Math.min(cap, outside) : outside) - padding);
      const available = Math.max(0, main.clientWidth - padding);
      setSpace((current) => (current.reference === reference && current.available === available ? current : { reference, available }));
    };
    read();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(read);
    observer?.observe(main);
    window.addEventListener("resize", read);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", read);
    };
  }, [layoutKey]);
  // Fit stays between 50% (a phone-width editor scrolls sideways rather than
  // shrinking the page to nothing) and 100%.
  const fit = space.reference && space.available ? Math.max(ZOOM_MIN / 100, Math.min(1, space.available / space.reference)) : 1;
  const scale = choice === "fit" ? fit : choice / 100;
  useLayoutEffect(() => {
    const root = document.documentElement.style;
    setPageZoom(scale);
    root.setProperty("--page-zoom", String(scale));
    if (space.reference) root.setProperty("--page-ref-width", `${space.reference}px`);
    // Wider than the space: room to scroll the page's right edge out from under the dock.
    const drawn = space.reference * scale;
    root.setProperty("--page-spill", drawn > space.available + 1 ? `${Math.ceil(drawn + dock)}px` : "0px");
    // The page keeps its unscaled height in the flow; the margin takes up the difference.
    const zoomed = document.querySelector<HTMLElement>(".page-zoom");
    const height = () => root.setProperty("--page-zoom-height", `${zoomed?.offsetHeight ?? 0}px`);
    height();
    const observer = zoomed && typeof ResizeObserver !== "undefined" ? new ResizeObserver(height) : null;
    if (zoomed) observer?.observe(zoomed);
    return () => observer?.disconnect();
  }, [scale, space, dock]);
  useEffect(
    () => () => {
      setPageZoom(1);
      for (const name of ["--page-zoom", "--page-ref-width", "--page-spill", "--page-zoom-height"]) document.documentElement.style.removeProperty(name);
    },
    [],
  );
  return { scale, percent: Math.round(scale * 100) };
}

// A panel or the inspector: docked in the dock beside the page, or floating
// where the Admin drags it by its header; Close hides it.
function Floating({
  className,
  label,
  title,
  mode,
  at,
  side = "left",
  hidden = false,
  onMode,
  onMove,
  onClose,
  children,
}: {
  className: string;
  label: string;
  title: string;
  mode: "docked" | "floating";
  at: { x: number; y: number };
  side?: "left" | "right";
  // Behind the dock's other tab (FLOW-486): kept mounted, not shown.
  hidden?: boolean;
  onMode: (mode: "docked" | "floating") => void;
  onMove: (at: { x: number; y: number }) => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const drag = useRef<{ x: number; y: number; from: { x: number; y: number } } | null>(null);
  const [draft, setDraft] = useState<{ x: number; y: number } | null>(null);
  const place = draft ?? at;
  const onDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (mode !== "floating" || event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, from: at };
  };
  const onMovePointer = (event: ReactPointerEvent<HTMLElement>) => {
    if (!drag.current) return;
    const x = Math.max(0, Math.min(window.innerWidth - 120, drag.current.from.x + event.clientX - drag.current.x));
    const y = Math.max(0, Math.min(window.innerHeight - 60, drag.current.from.y + event.clientY - drag.current.y));
    setDraft({ x, y });
  };
  const onUp = () => {
    if (drag.current && draft) onMove(draft);
    drag.current = null;
    setDraft(null);
  };
  const floatingStyle = side === "right" && !place.x ? { right: 16, top: place.y } : { left: place.x, top: place.y };
  return (
    <aside
      className={`${className} is-${mode} is-${side}`}
      aria-label={label}
      data-mode={mode}
      hidden={hidden}
      style={mode === "floating" ? floatingStyle : undefined}
    >
      <div className="editor-floating-header" onPointerDown={onDown} onPointerMove={onMovePointer} onPointerUp={onUp}>
        <strong>{title}</strong>
        <button
          type="button"
          className="editor-icon-button"
          aria-label={mode === "docked" ? `Float ${label}` : `Dock ${label}`}
          title={mode === "docked" ? "Float" : "Dock"}
          onClick={() => onMode(mode === "docked" ? "floating" : "docked")}
        >
          {mode === "docked" ? "Float" : "Dock"}
        </button>
        <button type="button" className="editor-icon-button" aria-label={`Close ${label}`} title="Close" onClick={onClose}>
          <X size={14} aria-hidden="true" />
        </button>
      </div>
      <div className="editor-floating-body">{children}</div>
    </aside>
  );
}

// ---- The Grid panel (FLOW-458) -----------------------------------------------------------

function GridPanel() {
  const editor = useEditor();
  const grid = editor?.activeGrid;
  if (!editor || !grid) return <p className="muted">Nothing on this page has a grid to edit.</p>;
  const { prefs, setPrefs } = editor;
  const pick = editor.pick?.gridKey === grid.key ? editor.pick.slot : null;
  const merge = pick ? getLine(grid.doc.grid, pick)?.merges.find((m) => m.x === pick.x && m.w === pick.w) : undefined;
  return (
    <div className="editor-grid-panel">
      <p className="editor-grid-of">{`Grid: ${grid.label}`}</p>
      <label className="editor-switch">
        <RoundCheck role="switch" checked={prefs.gridLines} onChange={(event) => setPrefs({ gridLines: event.target.checked })} />
        <span>Show grid lines</span>
      </label>
      <label className="editor-switch">
        <RoundCheck role="switch" checked={prefs.snap} onChange={(event) => setPrefs({ snap: event.target.checked })} />
        <span>Snap to grid</span>
      </label>
      <p className="muted editor-hint">Hold Alt while dragging to switch Snap to grid the other way.</p>
      <div className="editor-pick" role="group" aria-label="Picked cells">
        <span>{pick ? `Picked: ${pick.w > 1 ? "cells" : "cell"} in ${pick.sub !== undefined ? `stack row ${pick.sub + 1} of ` : ""}row ${pick.y + 1}, ${cellCrumb(pick).toLowerCase()}` : "Click a cell, then Shift and click another in the same row, to merge them."}</span>
        <Button variant="outline" disabled={!pick || pick.w < 2 || Boolean(merge)} onClick={() => pick && grid.run(mergeCells(grid.doc, pick, grid.names))}>
          Merge
        </Button>
        <Button variant="outline" disabled={!merge} onClick={() => pick && grid.run(unmergeRegion(grid.doc, pick, grid.names))}>
          Split merged cell
        </Button>
      </div>
      <ol className="editor-grid-rows">
        {grid.doc.grid.rows.map((row, y) => (
          <li key={`row-${y}`} className="editor-grid-row">
            <LineControls grid={grid} refAt={{ y }} line={row} title={`Row ${y + 1}`} />
            <div className="editor-grid-row-actions">
              <SplitMenu grid={grid} y={y} />
              <Button variant="ghost" onClick={() => grid.run(removeRow(grid.doc, {}, y, grid.names))}>
                {`Remove row ${y + 1}`}
              </Button>
            </div>
            {/* FLOW-528: the canvas bar's quick actions, for this row. */}
            <div className="editor-grid-row-quick" role="group" aria-label={`Row ${y + 1} quick actions`}>
              {rowActions(grid.doc, y, grid.names, () => contentHeight(rowElement(grid.key, y))).map((action) => (
                <Button key={action.label} variant="ghost" onClick={() => grid.run(action.run())}>
                  {action.label}
                </Button>
              ))}
            </div>
            {row.stacks.map((stack) => (
              <div key={`stack-${stack.x}`} className="editor-grid-stack" role="group" aria-label={`Stack in row ${y + 1}, ${cellCrumb({ y, x: stack.x, w: stack.w }).toLowerCase()}`}>
                <strong>{`Stack in ${cellCrumb({ y, x: stack.x, w: stack.w }).toLowerCase()}`}</strong>
                {stack.rows.map((line, sub) => (
                  <div key={`sub-${sub}`} className="editor-grid-subrow">
                    <LineControls grid={grid} refAt={{ y, at: stack.x, sub }} line={line} title={`Stack row ${sub + 1}`} />
                    <Button variant="ghost" onClick={() => grid.run(removeRow(grid.doc, { y, at: stack.x }, sub, grid.names))}>
                      {`Remove stack row ${sub + 1}`}
                    </Button>
                  </div>
                ))}
                <Button variant="outline" onClick={() => grid.run(addRow(grid.doc, { y, at: stack.x }, stack.rows.length))}>
                  + Stack row
                </Button>
                <Button variant="outline" onClick={() => grid.run(unstack(grid.doc, y, stack.x, grid.names))}>
                  Unstack
                </Button>
              </div>
            ))}
          </li>
        ))}
      </ol>
      <Button variant="outline" onClick={() => grid.run(addRow(grid.doc, {}, grid.doc.grid.rows.length))}>
        + Add row
      </Button>
    </div>
  );
}

// A row's (or a stack row's) height and columns, exactly; + Column.
function LineControls({ grid, refAt, line, title }: { grid: GridHandle; refAt: LineRef; line: GridLine; title: string }) {
  const name = refAt.sub !== undefined ? `Stack row ${refAt.sub + 1} in row ${refAt.y + 1}` : `Row ${refAt.y + 1}`;
  // A column is a % (basis points); a row's height is px (FLOW-528).
  const apply = (value: string, current: number, change: (value: number) => void, px: boolean) => {
    const number = Number(value.replace(/%|px/gi, "").trim());
    if (!value.trim() || !Number.isFinite(number)) return;
    const next = Math.round(px ? number : number * 100);
    if (next !== current) change(next);
  };
  const field = (label: string, current: number, change: (value: number) => void, px = false) => (
    <input
      key={`${label}-${current}`}
      aria-label={label}
      defaultValue={px ? String(current) : pct(current)}
      inputMode="decimal"
      size={5}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          apply(event.currentTarget.value, current, change, px);
        }
      }}
      onBlur={(event) => apply(event.currentTarget.value, current, change, px)}
    />
  );
  return (
    <div className="editor-line" role="group" aria-label={name}>
      <span className="editor-line-title">{title}</span>
      <label className="editor-line-height">
        {field(`${name} height (px)`, line.height, (px) => grid.run(setLineHeight(grid.doc as GridDoc, refAt, px)), true)}
        <span>px</span>
      </label>
      <span className="editor-line-cols">
        {line.cols.map((share, index) => (
          <span key={`col-${index}-${line.cols.length}`} className="editor-line-col">
            {field(`${name}, column ${index + 1} width (%)`, share, (basis) => grid.run(setColumnShare(grid.doc, refAt, index, basis)))}
            <span>%</span>
            {line.cols.length > 1 && (
              <button type="button" className="editor-icon-button" aria-label={`Remove column ${index + 1} of ${name.toLowerCase()}`} title="Remove column"
                onClick={() => grid.run(removeColumn(grid.doc, refAt, index, grid.names))}>
                <X size={12} aria-hidden="true" />
              </button>
            )}
          </span>
        ))}
      </span>
      <Button variant="outline" aria-label={`Add a column to ${name.toLowerCase()}`} onClick={() => grid.run(addColumn(grid.doc, refAt, line.cols.length))}>
        + Column
      </Button>
    </div>
  );
}

// "Split a cell ▾": one of the row's cells (or merged areas) into a stack of two.
function SplitMenu({ grid, y }: { grid: GridHandle; y: number }) {
  const row = grid.doc.grid.rows[y];
  const cells: Slot[] = [];
  for (let x = 0; x < row.cols.length; ) {
    const stack = row.stacks.find((s) => x >= s.x && x < s.x + s.w);
    const merge = row.merges.find((m) => x >= m.x && x < m.x + m.w);
    const span = stack ?? merge ?? { x, w: 1 };
    if (!stack) cells.push({ y, x: span.x, w: span.w });
    x = span.x + span.w;
  }
  return (
    <Dropdown
      aria-label={`Split a cell of row ${y + 1} into a stack`}
      value=""
      disabled={!cells.length}
      onChange={(event) => {
        const cell = cells[Number(event.target.value)];
        if (cell) grid.run(splitIntoStack(grid.doc, cell, 2, grid.names));
      }}
    >
      <option value="">Split a cell ▾</option>
      {cells.map((cell, index) => (
        <option key={`${cell.x}`} value={String(index)}>
          {cellCrumb(cell)}
        </option>
      ))}
    </Dropdown>
  );
}

// FLOW-468: keeps this session's unsaved changes in the device's storage
// (1 s after the last change) and, when Edit page starts with a recovered
// draft and nothing staged, offers it: Pick up applies it as pending edits
// (pages another Admin saved since are marked "Check before saving"), Throw
// them away clears it. Save and Cancel clear it too (copy.tsx).
type Offer = { draft: LiveEditDraft; changes: string[] | null };
function useEditDraft(pageName: string) {
  const live = useLiveEdit();
  const client = useQueryClient();
  const userId = usePermissions().actor?.userId ?? null;
  const [offer, setOffer] = useState<Offer | null>(null);
  const [checked, setChecked] = useState(false);
  const [check, setCheck] = useState<string[]>([]);
  const bases = useRef<DraftBases>({ layouts: {}, copy: {}, nav: "" });
  const names = useRef<Record<string, string>>({});
  const savedAt = (pageKey: string) => client.getQueryData<SavedLayout>(layoutQueryKey(pageKey))?.updatedAt ?? null;

  // On Edit page: a draft from an earlier session, when nothing is staged yet.
  useEffect(() => {
    bases.current.nav = navBase();
    const found = userId && !pendingCount(live.staged) ? readDraft(userId) : null;
    setChecked(true);
    if (!found) return;
    setOffer({ draft: found, changes: null });
    let gone = false;
    void (async () => {
      const layouts: Record<string, string | null> = {};
      try {
        const { layoutApi } = await import("../../services/layout");
        for (const pageKey of Object.keys(found.staged.layoutPending)) layouts[pageKey] = (await layoutApi.get(pageKey))?.updatedAt ?? null;
      } catch {
        // Offline or refused: the pages can't be checked; the draft still applies.
      }
      const changes = draftChanges(found, { layouts, copy: live.overrides, nav: navBase() });
      if (!gone) setOffer((current) => (current?.draft === found ? { ...current, changes } : current));
    })();
    return () => {
      gone = true;
    };
    // Once per session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the session's changes, 1 s after the last one.
  const count = pendingCount(live.staged);
  useEffect(() => {
    if (!checked || offer || !userId) return;
    const timer = window.setTimeout(() => {
      if (!count) {
        // Nothing left to keep (all undone, or saved).
        writeDraftGone(userId);
        return;
      }
      const staged = live.staged;
      for (const pageKey of Object.keys(staged.layoutPending)) {
        if (!(pageKey in bases.current.layouts)) bases.current.layouts[pageKey] = savedAt(pageKey);
        names.current[pageKey] ??= pageName;
      }
      for (const key of Object.keys(staged.pending)) if (!(key in bases.current.copy)) bases.current.copy[key] = live.overrides[key] ?? null;
      const keep = <V,>(record: Record<string, V>, keys: string[]) => Object.fromEntries(keys.filter((key) => key in record).map((key) => [key, record[key]]));
      writeDraft(userId, {
        version: 1,
        savedAt: Date.now(),
        staged,
        bases: {
          layouts: keep(bases.current.layouts, Object.keys(staged.layoutPending)),
          copy: keep(bases.current.copy, Object.keys(staged.pending)),
          nav: bases.current.nav,
        },
        names: keep(names.current, Object.keys(staged.layoutPending)),
      });
    }, 1000);
    return () => window.clearTimeout(timer);
    // live.staged stands for every staged change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live.staged, checked, offer, userId]);
  // "Check before saving" lasts until the changes are saved or dropped.
  useEffect(() => {
    if (!count && check.length) setCheck([]);
  }, [count, check.length]);

  return {
    offer,
    check,
    pickUp: () => {
      if (!offer) return;
      bases.current = { ...offer.draft.bases, layouts: { ...offer.draft.bases.layouts }, copy: { ...offer.draft.bases.copy } };
      names.current = { ...offer.draft.names };
      live.restore(offer.draft.staged);
      setCheck(offer.changes ?? []);
      setOffer(null);
    },
    throwAway: () => {
      if (userId) writeDraftGone(userId);
      setOffer(null);
    },
  };
}
const writeDraftGone = (userId: string) => {
  try {
    window.localStorage.removeItem(draftKey(userId));
  } catch {
    // Blocked storage: nothing was kept.
  }
};
