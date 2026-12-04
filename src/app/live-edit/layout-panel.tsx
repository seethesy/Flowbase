import { getLine, type GridDoc, type GridResult, type Slot } from "../../../shared/page-grid";
import { setColumnShare, setLineHeight } from "../../../shared/page-grid-edit";
import { InspectorCheck } from "./inspector-tabs";
import { pct } from "./grid-canvas";

// The Layout tab of a card or a box (FLOW-459): placement (Snap to grid or
// Free, with Bring forward and Send back for a free element, FLOW-462), its width in its
// row and the row's height (exact px, FLOW-528), Fill the whole space
// (FLOW-461), Show on phones (today's "Hide on phone", the other way round)
// and Lock (FLOW-455). Edit chrome: its wording isn't wrapped in <T>.

// A % (basis points), or with `px` a row's height in px (FLOW-528).
function Percent({ label, value, onApply, suffix, px = false }: { label: string; value: number; onApply: (value: number) => void; suffix: string; px?: boolean }) {
  const apply = (text: string) => {
    const number = Number(text.replace(/%|px/gi, "").trim());
    if (!text.trim() || !Number.isFinite(number)) return;
    const next = Math.round(px ? number : number * 100);
    if (next !== value) onApply(next);
  };
  return (
    <label className="layout-inspector-number">
      <span>{label}</span>
      <input
        key={value}
        aria-label={label}
        defaultValue={px ? String(value) : pct(value)}
        inputMode="decimal"
        size={6}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            apply(event.currentTarget.value);
          }
        }}
        onBlur={(event) => apply(event.currentTarget.value)}
      />
      <span>{suffix}</span>
    </label>
  );
}

export function LayoutPanel<D extends GridDoc>({
  doc,
  slot,
  run,
  fill,
  onFill,
  locked,
  onLock,
  phone,
  onPhone,
  free,
  onFree,
  onRestack,
}: {
  // The grid the element sits on and its cell there.
  doc: D;
  slot: Slot;
  // Applies a grid edit at once, or says why not.
  run: (result: GridResult<D>) => unknown;
  fill: boolean;
  onFill: (fill: boolean) => void;
  locked: boolean;
  onLock: (locked: boolean) => void;
  // Page blocks only: shown on phones.
  phone?: boolean;
  onPhone?: (shown: boolean) => void;
  // FLOW-462: placed freely inside its cell.
  free?: boolean;
  onFree?: (free: boolean) => void;
  onRestack?: (direction: "forward" | "back") => void;
}) {
  const line = getLine(doc.grid, slot);
  const width = line ? line.cols.slice(slot.x, slot.x + slot.w).reduce((a, b) => a + b, 0) : 0;
  return (
    <>
      <fieldset className="layout-style-choice">
        <legend>Placement</legend>
        <button type="button" aria-pressed={!free} disabled={locked || !onFree} onClick={() => free && onFree?.(false)}>
          Snap to grid
        </button>
        <button type="button" aria-pressed={Boolean(free)} disabled={locked || !onFree} onClick={() => !free && onFree?.(true)}>
          Free
        </button>
      </fieldset>
      <p className="muted layout-inspector-hint">
        {free
          ? "Sits anywhere in its cell, at the same % position on every screen. Drag it or its handles; the arrow keys nudge it."
          : "Fills its cell, one element per cell."}
      </p>
      {free && onRestack && (
        <div className="layout-inspector-row">
          <button type="button" className="layout-inspector-action" disabled={locked} onClick={() => onRestack("forward")}>
            Bring forward
          </button>
          <button type="button" className="layout-inspector-action" disabled={locked} onClick={() => onRestack("back")}>
            Send back
          </button>
        </div>
      )}
      {line &&
        (slot.w === 1 ? (
          <Percent label="Width in this row" value={width} suffix="%" onApply={(basis) => run(setColumnShare(doc, slot, slot.x, basis))} />
        ) : (
          <p className="muted layout-inspector-hint">{`Width in this row: ${pct(width)}% (merged across ${slot.w} columns; set each column in the Grid panel).`}</p>
        ))}
      {line && <Percent label="Row height" value={line.height} suffix="px" px onApply={(height) => run(setLineHeight(doc, slot, height))} />}
      {!free && (
        <InspectorCheck
          label="Fill the whole space"
          checked={fill}
          onChange={onFill}
          hint={fill ? "Fills its cell, as tall as the tallest card in its row." : "Keeps its own height: its row's set height at least."}
        />
      )}
      {onPhone && <InspectorCheck label="Show on phones" checked={Boolean(phone)} onChange={onPhone} />}
      <InspectorCheck label="Locked" checked={locked} onChange={onLock} hint={locked ? "Can't be moved, resized or deleted until unlocked." : undefined} />
    </>
  );
}
