import { Plus, X } from "lucide-react";
import { addTrack, removeTrack, slotAt, trackName, type Axis, type GridDoc, type GridResult, type Rect } from "../../../shared/page-grid";

// Pieces the page grid editor (FLOW-321) and the card grid editor (FLOW-390)
// share: track labels with exact percentages, cell geometry and keyboard
// navigation. Edit chrome: its wording isn't wrapped in <T>.

export type Cell = { x: number; y: number };

export const pct = (share: number) => (share / 100).toFixed(2).replace(/\.?0+$/, "");
export const rowMessage = (index: number, height: number) =>
  `${trackName("rows", index)} is ${pct(height)}% of the screen height; the other rows keep theirs.`;
export const gridArea = (r: Rect) => ({ gridColumn: `${r.x + 1} / span ${r.w}`, gridRow: `${r.y + 1} / span ${r.h}` });
export const bounds = (a: Rect, b: Rect): Rect => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};
const steps: Record<string, Cell> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } };

// The slot next to `from` in an arrow key's direction, or null at the edge.
export function neighbour(doc: GridDoc, from: Rect, key: string): Rect | null {
  const step = steps[key];
  if (!step) return null;
  const x = step.x > 0 ? from.x + from.w : step.x < 0 ? from.x - 1 : from.x;
  const y = step.y > 0 ? from.y + from.h : step.y < 0 ? from.y - 1 : from.y;
  if (x < 0 || y < 0 || x >= doc.grid.cols.length || y >= doc.grid.rows.length) return null;
  return slotAt(doc.grid, x, y);
}

// A track's label: its exact percentage, and add and remove buttons, each
// previewed before it applies.
export function TrackControls<D extends GridDoc>({
  axis,
  index,
  share,
  count,
  onShare,
  onAsk,
  doc,
  names,
  locked,
}: {
  axis: Axis;
  index: number;
  share: number;
  count: number;
  onShare: (axis: Axis, index: number, value: string, input: HTMLInputElement) => void;
  onAsk: (result: GridResult<D>) => void;
  doc: D;
  names: (id: string) => string;
  // While another edit is previewed.
  locked: boolean;
}) {
  const name = trackName(axis, index);
  const [before, after] = axis === "cols" ? ["left of", "right of"] : ["above", "below"];
  const noun = axis === "cols" ? "column" : "row";
  return (
    <span className="layout-track-controls">
      <button type="button" aria-label={`Add ${noun} ${before} ${name.toLowerCase()}`} title={`Add a ${noun} ${before} this one`} disabled={locked} onClick={() => onAsk(addTrack(doc, axis, index))}>
        <Plus size={12} aria-hidden="true" />
      </button>
      <label className="layout-track-share">
        <input
          key={`${axis}-${index}-${share}`}
          aria-label={`${name} ${axis === "cols" ? "width" : "height"} (%)`}
          defaultValue={pct(share)}
          inputMode="decimal"
          readOnly={locked}
          size={5}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              onShare(axis, index, event.currentTarget.value, event.currentTarget);
            } else if (event.key === "Escape") event.currentTarget.value = pct(share);
          }}
          onBlur={(event) => onShare(axis, index, event.currentTarget.value, event.currentTarget)}
        />
        <span aria-hidden="true">%</span>
      </label>
      <button type="button" aria-label={`Add ${noun} ${after} ${name.toLowerCase()}`} title={`Add a ${noun} ${after} this one`} disabled={locked} onClick={() => onAsk(addTrack(doc, axis, index + 1))}>
        <Plus size={12} aria-hidden="true" />
      </button>
      <button type="button" aria-label={`Remove ${name.toLowerCase()}`} title={`Remove this ${noun}`} disabled={locked || count === 1} onClick={() => onAsk(removeTrack(doc, axis, index, names))}>
        <X size={12} aria-hidden="true" />
      </button>
    </span>
  );
}
