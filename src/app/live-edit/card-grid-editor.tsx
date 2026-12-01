import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { EyeOff, GripHorizontal, Palette } from "lucide-react";
import { fieldDef, type SourceKey } from "../../../shared/fields";
import { layoutItemGone, textVariants, type BoxGrid, type LayoutBox } from "../../../shared/layout";
import { NoteSettings } from "./note-settings";
import {
  addBlock,
  allSlots,
  boxGridDoc,
  containsCell,
  dragDivider,
  emptySlots,
  fromBoxGridDoc,
  gridTemplate,
  growingRowTemplate,
  mergeCells,
  moveBlock,
  occupant,
  placeName,
  resizeRow,
  rowPixels,
  sameRect,
  setShare,
  slotAt,
  trackName,
  unmergeRegion,
  MAX_ROW,
  MIN_ROW,
  type Axis,
  type GridDoc,
  type GridResult,
  type Rect,
  type Target,
} from "../../../shared/page-grid";
import { Button } from "../../components/ui/button";
import { BoxContent, BOX_COL_GAP, BOX_ROW_GAP } from "../../components/layout-boxes";
import { AddFieldMenu, AddTextMenu, fieldBox, textBox, variantNames } from "./box-editor";
import { bounds, gridArea, neighbour, pct, rowMessage, TrackControls, type Cell } from "./grid-editor-parts";
import { DeleteLayoutButton, useDeletion } from "./layout-deletion";
import { styleClass, styleVars } from "./layout-style-view";
import { StylePopover } from "./layout-style";
import { useScreenHeight } from "./screen-height";

// A card's grid editor (FLOW-390): the page grid editor's behaviour and
// controls (FLOW-321) for the boxes inside a card. Columns are shares of the
// card's width and rows percentages of the screen height, sized by the dotted
// dividers (drag or arrow keys) or an exact percentage; rows and columns are
// added and removed, cells merged and unmerged, and each box sits in one cell
// or merged area. Add field and Add text ask for an empty cell or "New row at
// bottom". Every edit shows its outcome first; Esc cancels.
//
// Rows grow to fit their boxes here as in view mode, so the editor draws
// exactly what viewers see and nothing is ever cut off; each box's controls sit
// in a bar above its label and value, and the track labels in a margin outside
// the grid, so no control covers a box (FLOW-389). Edit chrome wording isn't
// wrapped in <T>.

type Placing = { kind: "field"; field: string } | { kind: "text"; variant: (typeof textVariants)[number] };
type Carry = { id: string; to: Cell | null; pointer: boolean };
type DividerDrag = { axis: Axis; index: number; startShares: number[]; startAt: number; pixels: number; shares: number[] };
type Doc = GridDoc<LayoutBox>;

// The pixel sizes of a grid's tracks as the browser laid them out.
const trackSizes = (template: string) =>
  template
    .split(" ")
    .map((part) => Number.parseFloat(part))
    .filter((value) => Number.isFinite(value));
const offsets = (sizes: number[], gap: number) => sizes.map((_, i) => sizes.slice(0, i).reduce((a, b) => a + b, 0) + gap * i);

export default function CardGridEditor({
  label,
  source,
  container,
  onChange,
  row = null,
  required = new Set<string>(),
  addFields = true,
  actions,
}: {
  // The card's name for keyboard users ("Fields of Event details").
  label: string;
  source: SourceKey;
  // Every box, deleted ones included, with the card's grid.
  container: BoxGrid;
  onChange: (next: BoxGrid) => void;
  // The record whose values the field boxes show, or null (a card builder).
  row?: Record<string, unknown> | null;
  // Fields that can't be hidden or deleted (registry `required`).
  required?: Set<string>;
  // Add field in the toolbar (a card builder picks fields in its Fields list).
  addFields?: boolean;
  // More toolbar buttons (Reset fields).
  actions?: ReactNode;
}) {
  const doc: Doc = boxGridDoc(container);
  const deletion = useDeletion();
  const screen = useScreenHeight();
  const frameRef = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<{ result: GridResult<Doc> } | null>(null);
  const [placing, setPlacing] = useState<Placing | null>(null);
  const [carry, setCarry] = useState<Carry | null>(null);
  const [divider, setDivider] = useState<DividerDrag | null>(null);
  const [selection, setSelection] = useState<{ anchor: Rect; cursor: Rect } | null>(null);
  const [styling, setStyling] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  // The tracks as laid out (rows grow to fit), for the guides and pointer drags.
  const [laid, setLaid] = useState<{ cols: number[]; rows: number[] }>({ cols: [], rows: [] });

  const name = (id: string) => {
    const box = doc.blocks.find((b) => b.id === id);
    if (!box) return id;
    return box.kind === "field" ? (fieldDef(source, box.field!)?.label ?? box.field!) : variantNames[box.kind];
  };
  const commit = (next: Doc) => onChange(fromBoxGridDoc(next));
  const patch = (id: string, values: Partial<LayoutBox>) =>
    commit({ ...doc, blocks: doc.blocks.map((box) => (box.id === id ? { ...box, ...values } : box)) });

  const cancelAll = useCallback(() => {
    setPreview(null);
    setPlacing(null);
    setCarry(null);
    setSelection(null);
    setDivider(null);
  }, []);
  const ask = (result: GridResult<Doc>) => {
    setPreview({ result });
    setMessage(result.ok ? result.outcome.message : result.reason);
  };
  const apply = () => {
    if (preview?.result.ok) {
      commit(preview.result.doc);
      setMessage(`Done: ${preview.result.outcome.message}`);
    }
    setPreview(null);
    setSelection(null);
  };
  const run = (result: GridResult<Doc>) => {
    if (!result.ok) {
      setPreview({ result });
      setMessage(result.reason);
      return;
    }
    commit(result.doc);
    setMessage(result.outcome.message);
  };

  useEffect(() => {
    if (!preview && !placing && !carry && !divider && !selection) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      cancelAll();
      setMessage("Cancelled. Nothing changed.");
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [preview, placing, carry, divider, selection, cancelAll]);

  // ---- Add field and Add text: into an empty cell or a new row at the bottom ----
  const place = (what: Placing, target: Target) => {
    setPlacing(null);
    const box = what.kind === "field" ? fieldBox(doc.blocks, what.field) : textBox(doc.blocks, what.variant);
    const added = what.kind === "field" ? (fieldDef(source, what.field)?.label ?? what.field) : variantNames[what.variant];
    run(addBlock(doc, box, target, (id) => (id === box.id ? added : name(id))));
  };
  const startPlacing = (next: Placing) => {
    cancelAll();
    if (!emptySlots(doc).length) {
      place(next, "bottom");
      return;
    }
    setPlacing(next);
    setMessage("Pick an empty cell, or a new row at the bottom. Esc cancels.");
  };

  // ---- Geometry: the laid-out tracks ------------------------------------------
  const view = preview?.result.ok ? preview.result.doc : doc;
  const cols = divider?.axis === "cols" ? divider.shares : view.grid.cols;
  const rows = divider?.axis === "rows" ? divider.shares : view.grid.rows;
  const template = { columns: gridTemplate(cols), rows: growingRowTemplate(rowPixels(rows, screen)) };
  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const measure = () => {
      const style = getComputedStyle(frame);
      const next = { cols: trackSizes(style.gridTemplateColumns), rows: trackSizes(style.gridTemplateRows) };
      setLaid((current) => (current.cols.join() === next.cols.join() && current.rows.join() === next.rows.join() ? current : next));
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(frame);
    return () => observer?.disconnect();
  });
  const colPx = laid.cols.length === cols.length ? laid.cols : cols.map(() => 0);
  const rowPx = laid.rows.length === rows.length ? laid.rows : rowPixels(rows, screen);
  const colAt = offsets(colPx, BOX_COL_GAP);
  const rowAt = offsets(rowPx, BOX_ROW_GAP);
  const cellAtPoint = (clientX: number, clientY: number): Cell | null => {
    const box = frameRef.current?.getBoundingClientRect();
    if (!box) return null;
    const px = clientX - box.left;
    const py = clientY - box.top;
    if (px < 0 || py < 0 || px > box.width || py > box.height) return null;
    const find = (at: number[], sizes: number[], gap: number, value: number) => {
      const index = at.findIndex((from, i) => value < from + sizes[i] + gap / 2);
      return index === -1 ? at.length - 1 : index;
    };
    return { x: find(colAt, colPx, BOX_COL_GAP, px), y: find(rowAt, rowPx, BOX_ROW_GAP, py) };
  };

  // ---- Moving boxes ------------------------------------------------------------
  const carryResult = carry?.to ? moveBlock(doc, carry.id, carry.to.x, carry.to.y, name) : null;
  const carryTarget = carry?.to ? slotAt(doc.grid, carry.to.x, carry.to.y) : null;
  useEffect(() => {
    const own = carry && doc.blocks.find((box) => box.id === carry.id);
    if (own && carryTarget && sameRect(own, carryTarget)) return;
    if (carry && carryResult) setMessage(carryResult.ok ? carryResult.outcome.message : carryResult.reason);
    // carryResult follows carry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carry?.id, carry?.to?.x, carry?.to?.y]);
  const drop = () => {
    if (carryResult?.ok) run(carryResult);
    else if (carryResult) setMessage(carryResult.reason);
    setCarry(null);
  };
  const onHandleDown = (event: PointerEvent<HTMLElement>, id: string) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    cancelAll();
    setCarry({ id, to: null, pointer: true });
  };
  const onHandleMove = (event: PointerEvent<HTMLElement>) => {
    if (!carry?.pointer) return;
    const cell = cellAtPoint(event.clientX, event.clientY);
    if (cell && (cell.x !== carry.to?.x || cell.y !== carry.to?.y)) setCarry({ ...carry, to: cell });
  };

  // ---- Selecting cells (merge, unmerge) and keyboard ------------------------------
  const selected = selection ? bounds(selection.anchor, selection.cursor) : null;
  const selectedRegion = selected ? doc.grid.regions.find((region) => sameRect(region, selected)) : undefined;
  const focusSlot = (r: Rect) => frameRef.current?.querySelector<HTMLElement>(`[data-slot="${r.x},${r.y}"]`)?.focus();
  const onSlotKey = (event: KeyboardEvent<HTMLElement>, here: Rect) => {
    if (event.target !== event.currentTarget) return;
    if (placing && (event.key === "Enter" || event.key === " ") && !occupant(doc, here)) {
      event.preventDefault();
      place(placing, { x: here.x, y: here.y });
      return;
    }
    const base = event.shiftKey && selection ? selection.cursor : here;
    const next = neighbour(doc, base, event.key);
    if (!next) return;
    event.preventDefault();
    if (event.shiftKey) {
      const anchor = selection?.anchor ?? here;
      setSelection({ anchor, cursor: next });
      setMessage(`Selected ${placeName(bounds(anchor, next))}.`);
    } else {
      setSelection({ anchor: next, cursor: next });
      focusSlot(next);
    }
  };
  const onSlotClick = (event: { shiftKey: boolean }, here: Rect) => {
    if (placing) {
      if (!occupant(doc, here)) place(placing, { x: here.x, y: here.y });
      return;
    }
    if (event.shiftKey && selection) setSelection({ anchor: selection.anchor, cursor: here });
    else setSelection({ anchor: here, cursor: here });
  };
  const onBoxKey = (event: KeyboardEvent<HTMLElement>, box: LayoutBox) => {
    if (event.target !== event.currentTarget) return;
    const here = { x: box.x, y: box.y, w: box.w, h: box.h };
    if (carry && carry.id === box.id) {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        drop();
        return;
      }
      const next = neighbour(doc, carryTarget ?? here, event.key);
      if (next) {
        event.preventDefault();
        setCarry({ ...carry, to: { x: next.x, y: next.y } });
      }
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      cancelAll();
      setCarry({ id: box.id, to: { x: box.x, y: box.y }, pointer: false });
      setMessage(`Picked up ${name(box.id)}. Arrow keys choose where it goes, Enter drops it, Esc cancels.`);
      return;
    }
    onSlotKey(event, here);
  };

  // ---- Tracks --------------------------------------------------------------------
  const onDividerDown = (event: PointerEvent<HTMLElement>, axis: Axis, index: number) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const shares = doc.grid[axis];
    const pixels = axis === "cols" ? colPx[index] + colPx[index + 1] : screen;
    setDivider({ axis, index, startShares: shares, shares, startAt: axis === "cols" ? event.clientX : event.clientY, pixels });
  };
  const onDividerMove = (event: PointerEvent<HTMLElement>) => {
    if (!divider) return;
    const delta = (divider.axis === "cols" ? event.clientX : event.clientY) - divider.startAt;
    if (divider.axis === "rows") {
      const shares = resizeRow(divider.startShares, divider.index, divider.startShares[divider.index] + (divider.pixels ? (delta * 10000) / divider.pixels : 0));
      setDivider({ ...divider, shares });
      setMessage(rowMessage(divider.index, shares[divider.index]));
      return;
    }
    const pair = divider.startShares[divider.index] + divider.startShares[divider.index + 1];
    const first = divider.startShares[divider.index] + (divider.pixels ? (delta * pair) / divider.pixels : 0);
    const shares = dragDivider(divider.startShares, divider.index, Math.round(first / 10) * 10);
    setDivider({ ...divider, shares });
    setMessage(`${trackName("cols", divider.index)} ${pct(shares[divider.index])}%, ${trackName("cols", divider.index + 1).toLowerCase()} ${pct(shares[divider.index + 1])}%.`);
  };
  const onDividerUp = () => {
    if (!divider) return;
    if (divider.shares !== divider.startShares) commit({ ...doc, grid: { ...doc.grid, [divider.axis]: divider.shares } });
    setDivider(null);
  };
  const onDividerKey = (event: KeyboardEvent<HTMLElement>, axis: Axis, index: number) => {
    const step = event.shiftKey ? 500 : 100;
    const delta = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -step : event.key === "ArrowRight" || event.key === "ArrowDown" ? step : 0;
    if (!delta) return;
    event.preventDefault();
    if (axis === "rows") {
      const next = resizeRow(doc.grid.rows, index, doc.grid.rows[index] + delta);
      commit({ ...doc, grid: { ...doc.grid, rows: next } });
      setMessage(rowMessage(index, next[index]));
      return;
    }
    const shares = dragDivider(doc.grid.cols, index, doc.grid.cols[index] + delta);
    commit({ ...doc, grid: { ...doc.grid, cols: shares } });
    setMessage(`${trackName("cols", index)} ${pct(shares[index])}%, ${trackName("cols", index + 1).toLowerCase()} ${pct(shares[index + 1])}%.`);
  };
  const exactShare = (axis: Axis, index: number, value: string, input: HTMLInputElement) => {
    const number = Number(value.replace("%", "").trim());
    if (!value.trim() || !Number.isFinite(number)) {
      input.value = pct(doc.grid[axis][index]);
      return;
    }
    const share = Math.round(number * 100);
    if (share === doc.grid[axis][index]) return;
    const result = setShare(doc.grid[axis], index, share, axis);
    if (!result.ok) {
      setPreview({ result });
      setMessage(result.reason);
      input.value = pct(doc.grid[axis][index]);
      return;
    }
    commit({ ...doc, grid: { ...doc.grid, [axis]: result.shares } });
    setMessage(axis === "rows" ? rowMessage(index, share) : `${trackName(axis, index)} is ${pct(share)}%; the other columns scale to fit.`);
  };

  // A divider never runs across a box that spans its boundary (FLOW-389 AC2):
  // it is drawn only beside the rows (or columns) where no box crosses it.
  const shownBoxes = view.blocks.filter((box) => !box.deleted && !box.removed);
  const crossesCol = (index: number, row: number) =>
    shownBoxes.some((box) => box.x <= index && box.x + box.w > index + 1 && box.y <= row && box.y + box.h > row);
  const crossesRow = (index: number, col: number) =>
    shownBoxes.some((box) => box.y <= index && box.y + box.h > index + 1 && box.x <= col && box.x + box.w > col);
  const colSegments = (index: number) => rows.map((_, row) => row).filter((row) => !crossesCol(index, row));
  const rowSegments = (index: number) => cols.map((_, col) => col).filter((col) => !crossesRow(index, col));

  const highlights: { rect: Rect; kind: string }[] = [];
  if (preview) {
    const result = preview.result;
    for (const rect of result.ok ? result.outcome.highlight : (result.highlight ?? [])) highlights.push({ rect, kind: result.ok ? "preview" : "refused" });
  }
  if (carry?.to && carryTarget) highlights.push({ rect: carryTarget, kind: carryResult?.ok ? "target" : "refused" });
  if (selected && !carry) highlights.push({ rect: selected, kind: "selection" });

  return (
    <div className="layout-card-grid" role="group" aria-label={label}>
      <div className="layout-card-grid-toolbar" role="toolbar" aria-label={`${label}: layout`}>
        {addFields && <AddFieldMenu source={source} boxes={doc.blocks.filter((box) => !layoutItemGone(box))} onAdd={(field) => startPlacing({ kind: "field", field })} />}
        <AddTextMenu onAdd={(variant) => startPlacing({ kind: "text", variant })} />
        <Button
          variant="outline"
          disabled={!selected || selected.w * selected.h < 2}
          title="Select two or more cells (click, then Shift and click or Shift and the arrow keys)"
          onClick={() => selected && ask(mergeCells(doc, selected, name))}
        >
          Merge
        </Button>
        <Button variant="outline" disabled={!selectedRegion} title="Select a merged area" onClick={() => selectedRegion && ask(unmergeRegion(doc, selectedRegion.x, selectedRegion.y, name))}>
          Unmerge
        </Button>
        {actions}
        {placing && (
          <span className="layout-picker" role="group" aria-label="Where it goes">
            <span>Pick an empty cell, or</span>
            <Button variant="outline" onClick={() => place(placing, "bottom")}>
              New row at bottom
            </Button>
            <Button variant="ghost" onClick={() => cancelAll()}>
              Cancel
            </Button>
          </span>
        )}
        {preview && (
          <span className="layout-preview" role="group" aria-label="Preview">
            {preview.result.ok ? (
              <>
                <Button onClick={apply}>Apply</Button>
                <Button variant="ghost" onClick={() => setPreview(null)}>
                  Cancel
                </Button>
              </>
            ) : (
              <Button variant="ghost" onClick={() => setPreview(null)}>
                OK
              </Button>
            )}
          </span>
        )}
        <p className={`layout-grid-message${preview && !preview.result.ok ? " is-refused" : ""}`} role="status" aria-live="polite">
          {message}
        </p>
      </div>
      <div className="layout-card-grid-area">
        <div
          ref={frameRef}
          className="layout-boxes layout-card-grid-frame"
          role="group"
          aria-label={`${label}: grid`}
          style={{ gridTemplateColumns: template.columns, gridTemplateRows: template.rows }}
        >
          {allSlots(view.grid).map((slot) => {
            const box = occupant(view, slot);
            const key = `${slot.x},${slot.y}`;
            const isSelected = Boolean(selected && containsCell(selected, slot.x, slot.y));
            if (!box)
              return (
                <div
                  key={`cell-${key}`}
                  className={`layout-grid-cell${slot.w * slot.h > 1 ? " is-merged" : ""}${placing ? " is-pickable" : ""}`}
                  style={gridArea(slot)}
                  data-slot={key}
                  data-empty-cell={key}
                  data-selected={isSelected ? "true" : undefined}
                  tabIndex={0}
                  role="button"
                  aria-label={`${placing ? "Place here: " : ""}Empty ${slot.w * slot.h > 1 ? "merged area" : "cell"}, ${placeName(slot)}`}
                  onClick={(event) => onSlotClick(event, slot)}
                  onKeyDown={(event) => onSlotKey(event, slot)}
                />
              );
            const boxName = name(box.id);
            const locked = box.kind === "field" && required.has(box.field!);
            return (
              <div
                key={box.id}
                className={`layout-card-box-frame${carry?.id === box.id ? " is-carried" : ""}`}
                style={gridArea(slot)}
                data-box-id={box.id}
                data-slot={key}
                data-selected={isSelected ? "true" : undefined}
                tabIndex={0}
                aria-label={`${boxName}, ${placeName(slot)}: Enter picks it up to move`}
                onKeyDown={(event) => onBoxKey(event, box)}
                onClick={(event) => {
                  if (event.target === event.currentTarget) onSlotClick(event, slot);
                }}
              >
                <div className="layout-box-bar">
                  <span
                    className="layout-handle"
                    title="Drag to move"
                    onPointerDown={(event) => onHandleDown(event, box.id)}
                    onPointerMove={onHandleMove}
                    onPointerUp={() => carry?.pointer && drop()}
                    onPointerCancel={() => setCarry(null)}
                  >
                    <GripHorizontal size={14} aria-hidden="true" />
                    {boxName}
                  </span>
                  <span className="layout-block-actions">
                    <button type="button" aria-label={`Style ${boxName}`} title="Style" onClick={() => setStyling(box.id)}>
                      <Palette size={14} />
                    </button>
                    {box.kind === "field" && !locked && (
                      <button
                        type="button"
                        className="layout-action-hide layout-box-remove"
                        aria-label={`Hide ${boxName}`}
                        title="Hide: its cell is left empty"
                        onClick={() => commit({ ...doc, blocks: doc.blocks.filter((b) => b.id !== box.id) })}
                      >
                        <EyeOff size={14} />
                      </button>
                    )}
                    {!locked && <DeleteLayoutButton name={boxName} onDelete={() => patch(box.id, { deleted: deletion(boxName) })} />}
                  </span>
                </div>
                {styling === box.id && (
                  <StylePopover style={box.style} onChange={(style) => patch(box.id, { style })} onClose={() => setStyling(null)} />
                )}
                <div className={`layout-box layout-box--${box.kind} ${styleClass(box.style)}`} style={styleVars(box.style)}>
                  {box.kind === "field" ? (
                    <BoxContent box={box} source={source} row={row} />
                  ) : (
                    <>
                      <textarea
                        className={`layout-text-input layout-text-input--${box.kind}`}
                        aria-label={`${boxName} text`}
                        value={box.text ?? ""}
                        maxLength={2000}
                        rows={box.kind === "heading" ? 1 : 2}
                        onChange={(event) => patch(box.id, { text: event.target.value })}
                      />
                      {box.kind === "note" && (
                        <NoteSettings name={boxName} title={box.noteTitle} editRoles={box.editRoles} onChange={(change) => patch(box.id, change)} />
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
          {highlights.map((highlight, index) => (
            <div
              key={`highlight-${index}`}
              className={`layout-grid-highlight is-${highlight.kind}`}
              style={gridArea(highlight.rect)}
              data-highlight={highlight.kind}
              aria-hidden="true"
            />
          ))}
          <div className="layout-grid-guides">
            {cols.map((share, index) => (
              <div key={`col-${index}`} className="layout-track-label is-col" style={{ left: colAt[index], width: colPx[index] }}>
                <TrackControls axis="cols" index={index} share={share} count={cols.length} onShare={exactShare} onAsk={ask} doc={doc} names={name} locked={Boolean(preview)} />
              </div>
            ))}
            {rows.map((share, index) => (
              <div key={`row-${index}`} className="layout-track-label is-row" style={{ top: rowAt[index], height: rowPx[index] }}>
                <TrackControls axis="rows" index={index} share={share} count={rows.length} onShare={exactShare} onAsk={ask} doc={doc} names={name} locked={Boolean(preview)} />
              </div>
            ))}
            {cols.slice(0, -1).map((_, index) => {
              const segments = colSegments(index);
              const props = (first: boolean) => ({
                onPointerDown: (event: PointerEvent<HTMLElement>) => onDividerDown(event, "cols", index),
                onPointerMove: onDividerMove,
                onPointerUp: onDividerUp,
                ...(first
                  ? {
                      role: "separator",
                      tabIndex: 0,
                      "aria-orientation": "vertical" as const,
                      "aria-label": `Divider between column ${index + 1} and column ${index + 2}`,
                      "aria-valuenow": Number(pct(cols[index])),
                      "aria-valuemin": 1,
                      "aria-valuemax": Number(pct(cols[index] + cols[index + 1] - 100)),
                      "aria-valuetext": `Column ${index + 1} ${pct(cols[index])}%, column ${index + 2} ${pct(cols[index + 1])}%`,
                      onKeyDown: (event: KeyboardEvent<HTMLElement>) => onDividerKey(event, "cols", index),
                    }
                  : { "aria-hidden": true }),
              });
              const className = `layout-divider is-col${divider?.axis === "cols" && divider.index === index ? " is-dragging" : ""}`;
              const left = colAt[index] + colPx[index];
              // Every row crossed by a box: the divider sits in the margin above the grid.
              if (!segments.length) return <div key={`col-divider-${index}`} className={className} style={{ left, top: -14, bottom: "auto", height: 12 }} {...props(true)} />;
              return segments.map((row, k) => (
                <div key={`col-divider-${index}-${row}`} className={className} style={{ left, top: rowAt[row], bottom: "auto", height: rowPx[row] }} {...props(k === 0)} />
              ));
            })}
            {rows.map((_, index) => {
              const segments = index === rows.length - 1 ? cols.map((_, col) => col) : rowSegments(index);
              const props = (first: boolean) => ({
                onPointerDown: (event: PointerEvent<HTMLElement>) => onDividerDown(event, "rows", index),
                onPointerMove: onDividerMove,
                onPointerUp: onDividerUp,
                ...(first
                  ? {
                      role: "separator",
                      tabIndex: 0,
                      "aria-orientation": "horizontal" as const,
                      "aria-label": `Lower edge of row ${index + 1}`,
                      "aria-valuenow": Number(pct(rows[index])),
                      "aria-valuemin": MIN_ROW / 100,
                      "aria-valuemax": MAX_ROW / 100,
                      "aria-valuetext": `Row ${index + 1} ${pct(rows[index])}% of the screen height`,
                      onKeyDown: (event: KeyboardEvent<HTMLElement>) => onDividerKey(event, "rows", index),
                    }
                  : { "aria-hidden": true }),
              });
              const className = `layout-divider is-row${divider?.axis === "rows" && divider.index === index ? " is-dragging" : ""}`;
              // In the gap below the row (FLOW-389: never over a box's content).
              const top = rowAt[index] + rowPx[index];
              if (!segments.length) return <div key={`row-divider-${index}`} className={className} style={{ top, left: -14, right: "auto", width: 12 }} {...props(true)} />;
              return segments.map((col, k) => (
                <div key={`row-divider-${index}-${col}`} className={className} style={{ top, left: colAt[col], right: "auto", width: colPx[col] }} {...props(k === 0)} />
              ));
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
