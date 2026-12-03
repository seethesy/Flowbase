import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import {
  ChevronDown,
  Grid3x3,
  LayoutList,
  Menu as MenuIcon,
  PanelRight,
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
import { draftKey, layoutQueryKey, layoutStyleProblems, pendingCount, pendingProblems, useLiveEdit } from "../copy";
import { usePermissions } from "../permissions";
import { changesText, draftChanges, navBase, readDraft, writeDraft, type DraftBases, type LiveEditDraft } from "./edit-draft";
import { inspectable, useEditor, type GridHandle, type PanelName } from "./editor-context";
import { AddPanel, DeletedPanel, StructurePanel } from "./editor-panels";
import { MenuPanel, WordsPanel } from "./editor-words-menu";
import { cellCrumb, pct } from "./grid-canvas";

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

const panels: { name: PanelName; label: string; icon: ReactNode }[] = [
  { name: "add", label: "Add", icon: <Plus size={18} aria-hidden="true" /> },
  { name: "structure", label: "Structure", icon: <LayoutList size={18} aria-hidden="true" /> },
  { name: "grid", label: "Grid", icon: <Grid3x3 size={18} aria-hidden="true" /> },
  { name: "menu", label: "Menu", icon: <MenuIcon size={18} aria-hidden="true" /> },
  { name: "words", label: "Words", icon: <Type size={18} aria-hidden="true" /> },
  { name: "deleted", label: "Deleted", icon: <Trash2 size={18} aria-hidden="true" /> },
];

// The record a record page's layout applies to (FLOW-455: "Applies to every event").
const recordNouns: Record<string, string> = {
  events: "event", clients: "client", venues: "venue", vendors: "vendor", staff: "staff member", inventory: "inventory item", proposals: "proposal",
};

const editable = (target: EventTarget | null) =>
  target instanceof HTMLElement && Boolean(target.closest("input, textarea, select, [contenteditable='true']"));

export default function EditorShell({ pageName }: { pageName: string }) {
  const live = useLiveEdit();
  const editor = useEditor();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveMenu, setSaveMenu] = useState(false);
  const main = editor?.grids.find((grid) => grid.main);
  const pageKey = main?.key.replace(/^page:/, "");
  const record = pageKey ? recordPages[pageKey] : undefined;
  const count = pendingCount(live);
  const invalid = pendingProblems(live.pending).length > 0 || layoutStyleProblems(live.layoutPending).length > 0;
  const prefs = editor?.prefs;
  // The inspector frame's body is where the selected element's tabs draw.
  const setInspectorHost = editor?.setInspectorHost;
  const inspectorHost = useCallback((element: HTMLDivElement | null) => setInspectorHost?.(element), [setInspectorHost]);

  // Ctrl/Cmd+Z undoes, Ctrl/Cmd+Shift+Z (or Ctrl+Y) redoes, outside text
  // fields (they keep their own undo). Esc selects the selection's parent.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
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
      if (event.key === "Escape" && editor?.selection && !editable(event.target) && !document.querySelector("[role='dialog'][data-state='open'], .live-copy-editor")) {
        // Esc clears a multi-selection (FLOW-467); otherwise it selects the parent.
        editor.select(editor.group.length ? null : (editor.selection.parent ?? null));
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [live, editor]);
  // The page's padding follows the docked panel and inspector.
  const docked = Boolean(prefs?.panel && prefs.panelMode === "docked");
  const inspecting = inspectable(editor?.selection?.kind);
  // A docked inspector stays for the whole session (empty until something is
  // selected), so selecting never narrows the page under the pointer.
  const inspectorDocked = prefs?.inspector === "docked";
  const inspectorShown = Boolean(prefs && (prefs.inspector === "docked" || (inspecting && prefs.inspector === "floating")));
  useEffect(() => {
    document.body.classList.add("workspace-editing");
    document.body.classList.toggle("workspace-panel-docked", docked);
    document.body.classList.toggle("workspace-inspector-docked", inspectorDocked);
    return () => document.body.classList.remove("workspace-editing", "workspace-panel-docked", "workspace-inspector-docked");
  }, [docked, inspectorDocked]);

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
          {count > 0 && <span className="editor-unsaved">{changesText(count)}</span>}
          {error && (
            <span role="alert" className="error-message">
              {error}
            </span>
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
      {!live.previewRole && (
        <>
          <nav className="editor-rail" aria-label="Editor tools">
            {panels.map((panel) => (
              <button
                key={panel.name}
                type="button"
                className="editor-rail-button"
                aria-pressed={prefs?.panel === panel.name}
                onClick={() => editor?.setPrefs({ panel: prefs?.panel === panel.name ? null : panel.name })}
              >
                {panel.icon}
                <span>{panel.label}</span>
              </button>
            ))}
          </nav>
          {prefs?.panel && (
            <Floating
              className="editor-panel"
              label={`${panels.find((panel) => panel.name === prefs.panel)?.label} panel`}
              title={panels.find((panel) => panel.name === prefs.panel)!.label}
              mode={prefs.panelMode}
              at={prefs.panelAt}
              onMode={(panelMode) => editor?.setPrefs({ panelMode })}
              onMove={(panelAt) => editor?.setPrefs({ panelAt })}
              onClose={() => editor?.setPrefs({ panel: null })}
            >
              {prefs.panel === "grid" ? (
                <GridPanel />
              ) : prefs.panel === "add" ? (
                <AddPanel />
              ) : prefs.panel === "structure" ? (
                <StructurePanel />
              ) : prefs.panel === "deleted" ? (
                <DeletedPanel />
              ) : prefs.panel === "words" ? (
                <WordsPanel />
              ) : (
                <MenuPanel />
              )}
            </Floating>
          )}
          {inspectorShown && prefs && (
            <Floating
              className="editor-inspector"
              label="Inspector"
              title={editor?.group.length ? `${editor.group.length} selected` : inspecting ? editor!.selection!.label : "Inspector"}
              mode={prefs.inspector === "floating" ? "floating" : "docked"}
              at={prefs.inspectorAt}
              side="right"
              onMode={(inspector) => editor?.setPrefs({ inspector })}
              onMove={(inspectorAt) => editor?.setPrefs({ inspectorAt })}
              onClose={() => editor?.setPrefs({ inspector: "closed" })}
            >
              {!inspecting && <p className="muted editor-inspector-empty">Select a card, a box, a heading, a button, a filter bar or a table to see its settings.</p>}
              <div ref={inspectorHost} />
            </Floating>
          )}
        </>
      )}
    </>
  );
}

// A panel or the inspector: docked beside the page, or floating where the
// Admin drags it by its header; Close hides it.
function Floating({
  className,
  label,
  title,
  mode,
  at,
  side = "left",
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
  const apply = (value: string, current: number, change: (basis: number) => void) => {
    const number = Number(value.replace("%", "").trim());
    if (!value.trim() || !Number.isFinite(number)) return;
    const basis = Math.round(number * 100);
    if (basis !== current) change(basis);
  };
  const field = (label: string, current: number, change: (basis: number) => void) => (
    <input
      key={`${label}-${current}`}
      aria-label={label}
      defaultValue={pct(current)}
      inputMode="decimal"
      size={5}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          apply(event.currentTarget.value, current, change);
        }
      }}
      onBlur={(event) => apply(event.currentTarget.value, current, change)}
    />
  );
  return (
    <div className="editor-line" role="group" aria-label={name}>
      <span className="editor-line-title">{title}</span>
      <label className="editor-line-height">
        {field(`${name} height (% of screen)`, line.height, (basis) => grid.run(setLineHeight(grid.doc as GridDoc, refAt, basis)))}
        <span>% of screen</span>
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
