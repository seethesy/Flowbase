import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
} from "react";
import { Plus } from "lucide-react";
import {
  allSlots,
  columnEdge,
  getLine,
  inStack,
  lineName,
  MAX_ROW,
  MIN_ROW,
  occupant,
  placeName,
  sameLine,
  sameSlot,
  slotKey,
  slotOf,
  trackPixels,
  type GridDoc,
  type GridItem,
  type GridLine,
  type GridRow,
  type GridResult,
  type LineRef,
  type Names,
  type Slot,
} from "../../../shared/page-grid";
import {
  dragLineDivider,
  moveBlock,
  resizeLine,
  setColumnShare,
  setLineHeight,
} from "../../../shared/page-grid-edit";
import { useEditor, useRegisterGrid, type GridHandle, type MiniAction, type Selection } from "./editor-context";
import { fillStyle, GridLayout } from "./grid-layout";

// The Workspace Builder canvas (FLOW-458): one grid being edited, page or
// card, drawn exactly as view mode draws it (FLOW-461) with the editing guides
// on top. Over each row: its own columns' percentages with draggable dividers
// between them (only that row changes); at its left, its height as "40% of
// screen", resized by dragging its lower edge (FLOW-357: 5%–200%, 0.1% steps);
// each percentage is one click from an exact value. Empty cells are outlined
// with "+" to put something there. Elements move by dragging them (or their
// Move handle) onto another cell, which swaps when it is taken, or with the
// keyboard: Enter picks up, the arrow keys move, Enter drops, Esc cancels.
// Every edit applies at once; Undo takes it back (FLOW-455), and a refused
// edit says why. "Show grid lines" off hides the guides, not the selection.
// Edit chrome: its wording isn't wrapped in <T>.

export const pct = (share: number) => (share / 100).toFixed(2).replace(/\.?0+$/, "");
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
// "Row 1 (40% of screen)", for the breadcrumb.
export const lineCrumb = (ref: LineRef, line: GridLine) =>
  `${capital(inStack(ref) ? `stack row ${ref.sub! + 1}` : `row ${ref.y + 1}`)} (${pct(line.height)}% of screen)`;
export const cellCrumb = (slot: Slot) => (slot.w > 1 ? `Columns ${slot.x + 1}–${slot.x + slot.w}` : `Column ${slot.x + 1}`);
// The breadcrumb from a grid's owner down to a cell.
export function slotCrumbs(doc: GridDoc, slot: Slot): string[] {
  const row = doc.grid.rows[slot.y];
  if (!row) return [];
  const crumbs = [lineCrumb({ y: slot.y }, row)];
  if (inStack(slot)) {
    const line = getLine(doc.grid, slot);
    crumbs.push("Stack");
    if (line) crumbs.push(lineCrumb(slot, line));
  }
  crumbs.push(cellCrumb(slot));
  return crumbs;
}

// What an element's frame needs from the canvas.
export type ItemFrame = {
  slot: Slot;
  style: CSSProperties;
  selected: boolean;
  carried: boolean;
  target: boolean;
  frameProps: HTMLAttributes<HTMLDivElement> & Record<`data-${string}`, string | undefined>;
  // Move from the mini toolbar: drag from its handle, or pick up with the keyboard.
  startMove: (event: ReactPointerEvent<HTMLElement>) => void;
  pickUp: () => void;
};

type Carry = { id: string; to: Slot | null; pointer: boolean };
type ColumnDrag = { ref: LineRef; index: number; startX: number; pairPx: number; start: number[]; first: number };
type EdgeDrag = { ref: LineRef; startY: number; start: number; height: number };
type Exact = { ref: LineRef; index: number | "height" };

// No divider inside a merged area or a stack: the boundary between columns
// `index` and `index + 1` is covered there, and an element sits across it.
function inside(line: GridLine, ref: LineRef, index: number) {
  const across = (span: { x: number; w: number }) => span.x <= index && span.x + span.w > index + 1;
  return line.merges.some(across) || (!inStack(ref) && "stacks" in line && (line as GridRow).stacks.some(across));
}

// Clicks on these inside an element act on them, not on the element.
const INTERACTIVE = "input, textarea, select, button, a, [contenteditable='true'], [role='button'], [role='separator'], [role='menuitem'], label";
// A native event already handled by an inner grid (a card grid inside a page block).
const handled = new WeakSet<Event>();
const clicked = new WeakSet<Event>();

export function GridCanvas<I extends GridItem>({
  gridKey,
  label,
  main,
  doc,
  commit,
  names,
  screen,
  colGap,
  rowGap,
  className,
  rootRef,
  rootProps,
  crumbs,
  parentSelection = null,
  placing,
  onPick,
  renderAdd,
  selectionFor,
  renderItem,
  onMessage,
}: {
  gridKey: string;
  label: string;
  main: boolean;
  doc: GridDoc<I>;
  commit: (doc: GridDoc<I>) => void;
  names: Names;
  screen: number;
  colGap: number;
  rowGap: number;
  className: string;
  rootRef?: Ref<HTMLDivElement>;
  rootProps?: HTMLAttributes<HTMLDivElement> & Record<`data-${string}`, string | undefined>;
  // The grid's owner in the breadcrumb (empty for a page).
  crumbs: string[];
  parentSelection?: Selection | null;
  // Placing something (Add, Restore): empty cells are picked to put it there.
  placing?: boolean;
  onPick?: (slot: Slot) => void;
  // What "+" in an empty cell offers.
  renderAdd?: (slot: Slot, close: () => void) => ReactNode;
  selectionFor: (item: I, slot: Slot, crumbs: string[]) => Selection;
  renderItem: (item: I, frame: ItemFrame) => ReactNode;
  onMessage?: (text: string, refused: boolean) => void;
}) {
  const editor = useEditor();
  const prefs = editor?.prefs;
  const gridLines = prefs?.gridLines ?? true;
  const own = useRef<HTMLDivElement | null>(null);
  const [carry, setCarry] = useState<Carry | null>(null);
  const [columnDrag, setColumnDrag] = useState<ColumnDrag | null>(null);
  const [edgeDrag, setEdgeDrag] = useState<EdgeDrag | null>(null);
  const [exact, setExact] = useState<Exact | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const say = useCallback(
    (text: string, refused = false) => {
      editor?.announce(text, refused);
      onMessage?.(text, refused);
    },
    [editor, onMessage],
  );
  const run = useCallback(
    (result: GridResult<GridDoc<I>>) => {
      if (!result.ok) {
        say(result.reason, true);
        return false;
      }
      commit(result.doc);
      say(result.outcome.message);
      return true;
    },
    [commit, say],
  );

  // The Grid panel edits this grid when it is selected, or it is the page's own.
  const handle = useMemo<GridHandle>(
    () => ({
      key: gridKey,
      label,
      main,
      doc: doc as GridDoc,
      names,
      run: run as GridHandle["run"],
      commit: commit as GridHandle["commit"],
    }),
    [gridKey, label, main, doc, names, run, commit],
  );
  useRegisterGrid(editor ? handle : null);

  // While a divider or an edge is dragged, the grid draws the draft.
  let view: GridDoc<I> = doc;
  if (columnDrag) view = dragLineDivider(view, columnDrag.ref, columnDrag.index, columnDrag.first);
  if (edgeDrag) view = resizeLine(view, edgeDrag.ref, edgeDrag.height);
  const slots = useMemo(() => allSlots(view.grid), [view.grid]);
  const slotByKey = useMemo(() => new Map(slots.map((slot) => [slotKey(slot), slot])), [slots]);

  // ---- Moving ------------------------------------------------------------------
  const target = carry?.to ?? null;
  const preview = carry && target ? moveBlock(doc, carry.id, target, names) : null;
  const slotUnder = (clientX: number, clientY: number): Slot | null => {
    for (const element of document.elementsFromPoint(clientX, clientY)) {
      const cell = (element as HTMLElement).closest?.<HTMLElement>("[data-slot-key]");
      if (cell?.dataset.gridKey === gridKey) return slotByKey.get(cell.dataset.slotKey!) ?? null;
    }
    return null;
  };
  const begin = (id: string, pointer: boolean) => {
    const item = doc.blocks.find((b) => b.id === id);
    if (!item) return false;
    if (item.locked) {
      say(`${names(id)} is locked. Unlock it to move it.`, true);
      return false;
    }
    setCarry({ id, to: pointer ? null : slotOf(item), pointer });
    say(pointer ? `Moving ${names(id)}. Drop it on a cell; a taken cell swaps.` : `Picked up ${names(id)}. Arrow keys choose where it goes, Enter drops it, Esc cancels.`);
    return true;
  };
  const drop = useCallback(() => {
    if (!carry) return;
    if (carry.to) {
      const item = doc.blocks.find((b) => b.id === carry.id);
      if (item && !sameSlot(slotOf(item), carry.to)) run(moveBlock(doc, carry.id, carry.to, names));
      else say("Dropped where it was. Nothing changed.");
    }
    setCarry(null);
  }, [carry, doc, names, run, say]);
  // Pointer moves while carrying, and the drag-to-move threshold.
  const pending = useRef<{ id: string; x: number; y: number } | null>(null);
  useEffect(() => {
    const move = (event: PointerEvent) => {
      const start = pending.current;
      if (start && !carry && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6) {
        pending.current = null;
        begin(start.id, true);
        return;
      }
      if (!carry?.pointer) return;
      const slot = slotUnder(event.clientX, event.clientY);
      if (slot && !(carry.to && sameSlot(carry.to, slot))) setCarry({ ...carry, to: slot });
    };
    const up = () => {
      pending.current = null;
      if (carry?.pointer) drop();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  });
  // Esc cancels a move or a drag with no change, before Esc selects the parent.
  useEffect(() => {
    if (!carry && !columnDrag && !edgeDrag) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setCarry(null);
      setColumnDrag(null);
      setEdgeDrag(null);
      say("Cancelled. Nothing changed.");
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [carry, columnDrag, edgeDrag, say]);
  useEffect(() => {
    if (!carry || !preview || !carry.to) return;
    // Still over its own cell: "Picked up …" stays.
    const from = doc.blocks.find((block) => block.id === carry.id);
    if (from && sameSlot(slotOf(from), carry.to)) return;
    say(preview.ok ? preview.outcome.message : preview.reason, !preview.ok);
    // preview follows carry.to.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carry?.to && slotKey(carry.to)]);

  // The cell next to `from` in an arrow key's direction, on screen.
  const neighbour = (from: Slot, key: string): Slot | null => {
    const root = own.current;
    if (!root) return null;
    const cells = [...root.querySelectorAll<HTMLElement>(`[data-grid-key="${CSS.escape(gridKey)}"][data-slot-key]`)];
    const here = cells.find((cell) => cell.dataset.slotKey === slotKey(from))?.getBoundingClientRect();
    if (!here) return null;
    const cx = here.left + here.width / 2;
    const cy = here.top + here.height / 2;
    let best: { slot: Slot; score: number } | null = null;
    for (const cell of cells) {
      if (cell.dataset.slotKey === slotKey(from)) continue;
      const r = cell.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const ahead =
        key === "ArrowRight" ? r.left >= here.right - 2 && r.top < here.bottom && r.bottom > here.top
        : key === "ArrowLeft" ? r.right <= here.left + 2 && r.top < here.bottom && r.bottom > here.top
        : key === "ArrowDown" ? r.top >= here.bottom - 2
        : key === "ArrowUp" ? r.bottom <= here.top + 2
        : false;
      if (!ahead) continue;
      const along = key === "ArrowLeft" || key === "ArrowRight" ? Math.abs(x - cx) : Math.abs(y - cy);
      const across = key === "ArrowLeft" || key === "ArrowRight" ? Math.abs(y - cy) : Math.abs(x - cx);
      const score = along + across * 2;
      const slot = slotByKey.get(cell.dataset.slotKey!);
      if (slot && (!best || score < best.score)) best = { slot, score };
    }
    return best?.slot ?? null;
  };

  // ---- Selection -----------------------------------------------------------------
  const selectedKey = editor?.selection?.key;
  const pick = editor?.pick?.gridKey === gridKey ? editor.pick.slot : null;
  const selectItem = (item: I, slot: Slot) => editor?.select(selectionFor(item, slot, [...crumbs, ...slotCrumbs(doc, slot)]));
  const cellSelection = (slot: Slot): Selection => ({
    key: `cell:${gridKey}:${slotKey(slot)}`,
    kind: "cell",
    label: `Empty ${slot.w > 1 ? "merged area" : "cell"}`,
    crumbs: [...crumbs, ...slotCrumbs(doc, slot)],
    gridKey,
    slot,
    parent: parentSelection,
  });
  // Click a cell to pick it; Shift and click another in the same row to pick
  // the cells between (Merge in the Grid panel).
  const pickCell = (slot: Slot, extend: boolean) => {
    if (!editor) return;
    if (extend && pick && sameLine(pick, slot)) {
      const x = Math.min(pick.x, slot.x);
      const range = { ...slot, x, w: Math.max(pick.x + pick.w, slot.x + slot.w) - x };
      editor.setPick({ gridKey, slot: range });
      say(`Picked ${placeName(range)}. Merge it in the Grid panel.`);
      return true;
    }
    editor.setPick({ gridKey, slot });
    return false;
  };

  // The selection follows its element when it moves (fresh breadcrumb and cell).
  useEffect(() => {
    if (!editor?.selection || editor.selection.gridKey !== gridKey || editor.selection.kind === "cell") return;
    const item = doc.blocks.find((b) => occupant(doc, slotOf(b)) === b && selectionFor(b, slotOf(b), []).key === editor.selection!.key);
    if (!item) return;
    const fresh = selectionFor(item, slotOf(item), [...crumbs, ...slotCrumbs(doc, slotOf(item))]);
    if (fresh.crumbs.join("|") !== editor.selection.crumbs.join("|")) editor.select(fresh);
    // Only when the grid changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc]);

  const itemFrame = (item: I, slot: Slot, style: CSSProperties): ItemFrame => {
    const isSelected = selectedKey === selectionFor(item, slot, []).key;
    const picked = Boolean(pick && sameLine(pick, slot) && slot.x >= pick.x && slot.x + slot.w <= pick.x + pick.w);
    return {
      slot,
      style: { ...style, ...fillStyle(item, view.grid, slot, screen, false) },
      selected: isSelected,
      carried: carry?.id === item.id,
      target: Boolean(target && sameSlot(target, slot) && carry?.id !== item.id),
      startMove: (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        begin(item.id, true);
      },
      pickUp: () => {
        begin(item.id, false);
        own.current?.querySelector<HTMLElement>(`[data-grid-key="${CSS.escape(gridKey)}"][data-slot-key="${slotKey(slot)}"]`)?.focus();
      },
      frameProps: {
        tabIndex: 0,
        "data-grid-key": gridKey,
        "data-slot-key": slotKey(slot),
        "data-selected": isSelected ? "true" : undefined,
        "data-picked": picked ? "true" : undefined,
        "data-drop-target": target && sameSlot(target, slot) && carry?.id !== item.id ? (preview?.ok ? "ok" : "refused") : undefined,
        "aria-label": `${names(item.id)}, ${placeName(slot)}: Enter picks it up to move`,
        onPointerDown: (event) => {
          if (handled.has(event.nativeEvent)) return;
          handled.add(event.nativeEvent);
          if (event.shiftKey && pickCell(slot, true)) return;
          // A control inside the element (a heading's Style, a button) selects
          // the element on click instead: the mini toolbar showing up under
          // the pointer would otherwise take the click.
          if ((event.target as HTMLElement).closest(INTERACTIVE)) return;
          if (!isSelected) selectItem(item, slot);
          editor?.setPick({ gridKey, slot });
          if (event.button === 0 && !item.locked) pending.current = { id: item.id, x: event.clientX, y: event.clientY };
        },
        onClick: (event) => {
          if (clicked.has(event.nativeEvent)) return;
          clicked.add(event.nativeEvent);
          if (!(event.target as HTMLElement).closest(INTERACTIVE) || event.shiftKey) return;
          if (!isSelected) selectItem(item, slot);
          editor?.setPick({ gridKey, slot });
        },
        onFocus: (event) => {
          if (event.target === event.currentTarget && !isSelected) selectItem(item, slot);
        },
        onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
          if (event.target !== event.currentTarget) return;
          if (carry && carry.id === item.id && !carry.pointer) {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              drop();
              return;
            }
            const next = neighbour(carry.to ?? slot, event.key);
            if (next) {
              event.preventDefault();
              setCarry({ ...carry, to: next });
            }
            return;
          }
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            begin(item.id, false);
            return;
          }
          const next = neighbour(slot, event.key);
          if (next) {
            event.preventDefault();
            own.current?.querySelector<HTMLElement>(`[data-grid-key="${CSS.escape(gridKey)}"][data-slot-key="${slotKey(next)}"]`)?.focus();
          }
        },
      },
    };
  };

  // ---- Dividers, edges and exact values ---------------------------------------------
  const lineNoun = (ref: LineRef) => lineName(ref);
  const onColumnDown = (event: ReactPointerEvent<HTMLElement>, ref: LineRef, index: number) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const line = getLine(doc.grid, ref)!;
    const width = event.currentTarget.parentElement?.parentElement?.clientWidth ?? 0;
    const px = trackPixels(width, line.cols, colGap);
    setColumnDrag({ ref, index, startX: event.clientX, pairPx: px[index] + px[index + 1], start: line.cols, first: line.cols[index] });
  };
  const onColumnMove = (event: ReactPointerEvent<HTMLElement>) => {
    if (!columnDrag) return;
    const pair = columnDrag.start[columnDrag.index] + columnDrag.start[columnDrag.index + 1];
    const delta = columnDrag.pairPx ? ((event.clientX - columnDrag.startX) * pair) / columnDrag.pairPx : 0;
    const first = Math.round((columnDrag.start[columnDrag.index] + delta) / 10) * 10;
    if (first !== columnDrag.first) {
      setColumnDrag({ ...columnDrag, first });
      const cols = dragLineDivider(doc, columnDrag.ref, columnDrag.index, first).grid;
      const line = getLine(cols, columnDrag.ref)!;
      say(`${capital(lineNoun(columnDrag.ref))}: column ${columnDrag.index + 1} ${pct(line.cols[columnDrag.index])}%, column ${columnDrag.index + 2} ${pct(line.cols[columnDrag.index + 1])}%.`);
    }
  };
  const onColumnUp = () => {
    if (!columnDrag) return;
    if (columnDrag.first !== columnDrag.start[columnDrag.index]) commit(dragLineDivider(doc, columnDrag.ref, columnDrag.index, columnDrag.first));
    setColumnDrag(null);
  };
  const onColumnKey = (event: KeyboardEvent<HTMLElement>, ref: LineRef, index: number) => {
    const step = event.shiftKey ? 500 : 100;
    const delta = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
    if (!delta) return;
    event.preventDefault();
    const line = getLine(doc.grid, ref)!;
    const next = dragLineDivider(doc, ref, index, line.cols[index] + delta);
    commit(next);
    const cols = getLine(next.grid, ref)!.cols;
    say(`${capital(lineNoun(ref))}: column ${index + 1} ${pct(cols[index])}%, column ${index + 2} ${pct(cols[index + 1])}%.`);
  };
  const heightMessage = (ref: LineRef, height: number) => `${capital(lineNoun(ref))} is ${pct(height)}% of the screen height; the other rows keep theirs.`;
  const onEdgeDown = (event: ReactPointerEvent<HTMLElement>, ref: LineRef) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const height = getLine(doc.grid, ref)!.height;
    setEdgeDrag({ ref, startY: event.clientY, start: height, height });
  };
  const onEdgeMove = (event: ReactPointerEvent<HTMLElement>) => {
    if (!edgeDrag) return;
    const height = edgeDrag.start + (screen ? ((event.clientY - edgeDrag.startY) * 10000) / screen : 0);
    const next = getLine(resizeLine(doc, edgeDrag.ref, height).grid, edgeDrag.ref)!.height;
    if (next !== edgeDrag.height) {
      setEdgeDrag({ ...edgeDrag, height: next });
      say(heightMessage(edgeDrag.ref, next));
    }
  };
  const onEdgeUp = () => {
    if (!edgeDrag) return;
    if (edgeDrag.height !== edgeDrag.start) commit(resizeLine(doc, edgeDrag.ref, edgeDrag.height));
    setEdgeDrag(null);
  };
  const onEdgeKey = (event: KeyboardEvent<HTMLElement>, ref: LineRef) => {
    const step = event.shiftKey ? 500 : 100;
    const delta = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
    if (!delta) return;
    event.preventDefault();
    const next = resizeLine(doc, ref, getLine(doc.grid, ref)!.height + delta);
    commit(next);
    say(heightMessage(ref, getLine(next.grid, ref)!.height));
  };
  const applyExact = (target: Exact, value: string) => {
    setExact(null);
    const number = Number(value.replace("%", "").trim());
    if (!value.trim() || !Number.isFinite(number)) return;
    const basis = Math.round(number * 100);
    const line = getLine(doc.grid, target.ref);
    if (!line) return;
    if (target.index === "height") {
      if (basis !== line.height) run(setLineHeight(doc, target.ref, basis));
    } else if (basis !== line.cols[target.index]) run(setColumnShare(doc, target.ref, target.index, basis));
  };
  const exactInput = (at: Exact, value: number, name: string) => (
    <input
      className="layout-exact-input"
      aria-label={name}
      defaultValue={pct(value)}
      inputMode="decimal"
      size={5}
      autoFocus
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          applyExact(at, event.currentTarget.value);
        } else if (event.key === "Escape") {
          event.stopPropagation();
          setExact(null);
        }
      }}
      onBlur={(event) => applyExact(at, event.currentTarget.value)}
    />
  );
  const sameExact = (a: Exact | null, ref: LineRef, index: number | "height") => Boolean(a && sameLine(a.ref, ref) && a.index === index);

  const lineChrome = (ref: LineRef, line: GridLine) => {
    if (!gridLines) return null;
    const noun = capital(lineNoun(ref));
    const total = line.cols.reduce((a, b) => a + b, 0) || 1;
    const draggingEdge = edgeDrag && sameLine(edgeDrag.ref, ref);
    // A stack's rows show their dividers and lower edge; their exact sizes are
    // in the Grid panel, so no label sits over the stack's cells.
    const sub = inStack(ref);
    return (
      <div className={`layout-line-guides${inStack(ref) ? " is-sub" : ""}`} data-guides={inStack(ref) ? `${ref.y}.${ref.at}.${ref.sub}` : `${ref.y}`}>
        <div className="layout-col-labels">
          {!sub && line.cols.map((share, index) => (
            <span
              key={`label-${index}`}
              className="layout-col-label"
              style={{ left: columnEdge(line.cols, index, colGap), width: `calc((100% - ${colGap * (line.cols.length - 1)}px) * ${share / total})` }}
            >
              {sameExact(exact, ref, index) ? (
                exactInput({ ref, index }, share, `${noun}, column ${index + 1} width (%)`)
              ) : (
                <button type="button" aria-label={`${noun}, column ${index + 1}: ${pct(share)}%. Exact %…`} title="Exact %…" onClick={() => setExact({ ref, index })}>
                  {`${pct(share)}%`}
                </button>
              )}
            </span>
          ))}
          {line.cols.slice(0, -1).map((_, index) => inside(line, ref, index) ? null : (
            <div
              key={`divider-${index}`}
              className={`layout-divider is-col${columnDrag && sameLine(columnDrag.ref, ref) && columnDrag.index === index ? " is-dragging" : ""}`}
              style={{ left: `calc(${columnEdge(line.cols, index + 1, colGap)} - ${colGap / 2}px)` }}
              role="separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-label={`Divider between column ${index + 1} and column ${index + 2} of ${lineNoun(ref)}`}
              aria-valuenow={Number(pct(line.cols[index]))}
              aria-valuemin={1}
              aria-valuemax={Number(pct(line.cols[index] + line.cols[index + 1] - 100))}
              aria-valuetext={`Column ${index + 1} ${pct(line.cols[index])}%, column ${index + 2} ${pct(line.cols[index + 1])}%`}
              onPointerDown={(event) => onColumnDown(event, ref, index)}
              onPointerMove={onColumnMove}
              onPointerUp={onColumnUp}
              onKeyDown={(event) => onColumnKey(event, ref, index)}
            />
          ))}
        </div>
        {!sub && <span className="layout-row-label">
          {sameExact(exact, ref, "height") ? (
            exactInput({ ref, index: "height" }, line.height, `${noun} height (% of screen)`)
          ) : (
            <button type="button" aria-label={`${noun} height: ${pct(line.height)}% of screen. Exact %…`} title="Exact %…" onClick={() => setExact({ ref, index: "height" })}>
              {`${pct(line.height)}% of screen`}
            </button>
          )}
        </span>}
        <div
          className={`layout-divider is-row${draggingEdge ? " is-dragging" : ""}`}
          style={{ bottom: -rowGap, height: rowGap }}
          role="separator"
          tabIndex={0}
          aria-orientation="horizontal"
          aria-label={`Lower edge of ${lineNoun(ref)}`}
          aria-valuenow={Number(pct(line.height))}
          aria-valuemin={MIN_ROW / 100}
          aria-valuemax={MAX_ROW / 100}
          aria-valuetext={`${noun} ${pct(line.height)}% of the screen height`}
          onPointerDown={(event) => onEdgeDown(event, ref)}
          onPointerMove={onEdgeMove}
          onPointerUp={onEdgeUp}
          onKeyDown={(event) => onEdgeKey(event, ref)}
        />
      </div>
    );
  };

  const renderEmpty = (slot: Slot, style: CSSProperties) => {
    const key = slotKey(slot);
    const isTarget = Boolean(target && sameSlot(target, slot));
    const picked = Boolean(pick && sameLine(pick, slot) && slot.x >= pick.x && slot.x + slot.w <= pick.x + pick.w);
    const selected = selectedKey === `cell:${gridKey}:${key}`;
    const where = placeName(slot);
    return (
      <div
        key={`cell-${key}`}
        className={`layout-grid-cell${slot.w > 1 ? " is-merged" : ""}${placing ? " is-pickable" : ""}${gridLines ? "" : " is-plain"}`}
        style={style}
        data-grid-key={gridKey}
        data-slot-key={key}
        data-empty-cell={key}
        data-selected={selected ? "true" : undefined}
        data-picked={picked ? "true" : undefined}
        data-drop-target={isTarget ? (preview?.ok ? "ok" : "refused") : undefined}
        tabIndex={0}
        role="button"
        aria-label={`${placing ? "Place here: " : ""}Empty ${slot.w > 1 ? "merged area" : "cell"}, ${where}`}
        onPointerDown={(event) => {
          if (handled.has(event.nativeEvent)) return;
          handled.add(event.nativeEvent);
        }}
        onClick={(event) => {
          // Shift and click anywhere in the cell, its "+" included, picks it.
          if (event.target !== event.currentTarget && !event.shiftKey) return;
          if (placing) {
            onPick?.(slot);
            return;
          }
          if (pickCell(slot, event.shiftKey)) return;
          editor?.select(cellSelection(slot));
        }}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            if (placing) onPick?.(slot);
            else {
              pickCell(slot, event.shiftKey);
              editor?.select(cellSelection(slot));
            }
            return;
          }
          const next = neighbour(slot, event.key);
          if (next) {
            event.preventDefault();
            own.current?.querySelector<HTMLElement>(`[data-grid-key="${CSS.escape(gridKey)}"][data-slot-key="${slotKey(next)}"]`)?.focus();
          }
        }}
      >
        {!placing && renderAdd && (
          <span className="layout-add-here">
            <button type="button" aria-label={`Add to ${where}`} title="Add something here" aria-expanded={adding === key} onClick={(event) => {
              if (event.shiftKey) return;
              event.stopPropagation();
              setAdding(adding === key ? null : key);
            }}>
              <Plus size={14} aria-hidden="true" />
            </button>
            {adding === key && (
              <span className="layout-add-menu" role="menu" aria-label={`Add to ${where}`}>
                {renderAdd(slot, () => setAdding(null))}
              </span>
            )}
          </span>
        )}
      </div>
    );
  };

  const setRoot = (element: HTMLDivElement | null) => {
    own.current = element;
    if (typeof rootRef === "function") rootRef(element);
    else if (rootRef) (rootRef as { current: HTMLDivElement | null }).current = element;
  };
  return (
    <GridLayout
      grid={view.grid}
      items={view.blocks.filter((item) => occupant(view, slotOf(item)) === item)}
      screen={screen}
      colGap={colGap}
      rowGap={rowGap}
      className={`${className}${gridLines ? " is-guided" : " is-unguided"}${carry ? " is-moving" : ""}`}
      rootRef={setRoot}
      rootProps={{ role: "group", "aria-label": label, "data-grid-key": gridKey, ...rootProps }}
      renderItem={(item, place) => renderItem(item, itemFrame(item, place.slot, place.style))}
      renderEmpty={renderEmpty}
      lineChrome={lineChrome}
    />
  );
}

// The selection's floating mini toolbar (FLOW-455): above the selected
// element, its buttons by kind (a card: Edit, Move, Lock, Hide, Delete).
export function MiniToolbar({ name, actions, extra }: { name: string; actions: MiniAction[]; extra?: ReactNode }) {
  return (
    <div className="layout-mini-toolbar" role="toolbar" aria-label={`${name} tools`} onPointerDown={(event) => event.stopPropagation()}>
      {actions.map((action) => (
        <button
          key={action.id}
          type="button"
          className={`layout-mini-button${action.danger ? " is-danger" : ""}`}
          aria-label={action.name}
          aria-pressed={action.pressed === undefined ? undefined : action.pressed}
          title={action.disabled ?? action.label}
          disabled={Boolean(action.disabled)}
          onPointerDown={action.onPointerDown}
          onClick={(event) => action.onClick?.(event)}
        >
          {action.icon}
          <span>{action.label}</span>
        </button>
      ))}
      {extra}
    </div>
  );
}
