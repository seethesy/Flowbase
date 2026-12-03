import type { CSSProperties, HTMLAttributes, ReactNode, Ref } from "react";
import {
  gridTemplate,
  linePixels,
  slotOf,
  sameSlot,
  type GridItem,
  type GridLine,
  type LineRef,
  type PageGridSpec,
  type Slot,
} from "../../../shared/page-grid";

// Draws a version 5 grid (FLOW-454) the same way in view and edit mode
// (FLOW-461): the rows one under another, each its own CSS grid with its own
// columns; a stack is a column of sub-rows, each again its own grid. A row is
// its percentage of the screen height at least and grows to fit; every cell's
// element stretches to the row's height (FLOW-461), so a row that grows
// stretches every element in it, and a stack's sub-rows share the extra
// space. The caller renders each element (and, in edit mode, each empty cell
// and each line's guides).

export type CellPlace = { slot: Slot; style: CSSProperties };

type Props<I extends GridItem> = {
  grid: PageGridSpec;
  // The elements placed on the grid, each in its slot.
  items: I[];
  screen: number;
  colGap: number;
  rowGap: number;
  className: string;
  rootRef?: Ref<HTMLDivElement>;
  rootProps?: HTMLAttributes<HTMLDivElement> & Record<`data-${string}`, string | undefined>;
  renderItem: (item: I, place: CellPlace) => ReactNode;
  // Edit mode: an empty cell or merged area.
  renderEmpty?: (slot: Slot, style: CSSProperties) => ReactNode;
  // A line whose elements are all folded (FLOW-422) drops its set height.
  collapsed?: (ref: LineRef) => boolean;
  // A partly folded line keeps the height it had while all its cards were open.
  reservedHeight?: (ref: LineRef) => number;
  // Edit mode: guides drawn over a line (absolutely placed in it).
  lineChrome?: (ref: LineRef, line: GridLine) => ReactNode;
};

const column = (slot: Slot): CSSProperties => ({ gridColumn: `${slot.x + 1} / span ${slot.w}` });

export function GridLayout<I extends GridItem>({
  grid,
  items,
  screen,
  colGap,
  rowGap,
  className,
  rootRef,
  rootProps,
  renderItem,
  renderEmpty,
  collapsed,
  reservedHeight,
  lineChrome,
}: Props<I>) {
  // A line's cells left to right; a row's stacks where they sit, so the
  // reading order (and Tab order) follows the page.
  const cells = <H extends { x: number; w: number }>(line: GridLine, ref: LineRef, hosts: H[], renderHost?: (host: H) => ReactNode) => {
    const out: ReactNode[] = [];
    for (let x = 0; x < line.cols.length; ) {
      const host = hosts.find((h) => x >= h.x && x < h.x + h.w);
      if (host) {
        out.push(renderHost?.(host));
        x = host.x + host.w;
        continue;
      }
      const merge = line.merges.find((m) => x >= m.x && x < m.x + m.w);
      const slot: Slot = { ...ref, x: merge?.x ?? x, w: merge?.w ?? 1 };
      const item = items.find((i) => sameSlot(slotOf(i), slot));
      if (item) out.push(renderItem(item, { slot, style: column(slot) }));
      else if (renderEmpty) out.push(renderEmpty(slot, column(slot)));
      x = slot.x + slot.w;
    }
    return out;
  };
  const lineStyle = (line: GridLine, ref: LineRef): CSSProperties => ({
    gridTemplateColumns: gridTemplate(line.cols),
    columnGap: colGap,
    minHeight: collapsed?.(ref) ? undefined : Math.max(linePixels(line, screen), reservedHeight?.(ref) ?? 0),
  });
  return (
    <div ref={rootRef} className={className} style={{ rowGap }} {...rootProps}>
      {grid.rows.map((row, y) => {
        const ref: LineRef = { y };
        return (
          <div key={`row-${y}`} className="grid-line grid-row" data-row={y} style={lineStyle(row, ref)}>
            {cells(row, ref, row.stacks, (stack) => (
              <div
                key={`stack-${stack.x}`}
                className="grid-stack"
                data-stack={`${y}.${stack.x}`}
                style={{
                  ...column({ y, x: stack.x, w: stack.w }),
                  rowGap,
                  gridTemplateRows: stack.rows
                    .map((line, sub) => {
                      const subRef = { y, at: stack.x, sub };
                      return collapsed?.(subRef) ? "auto" : `minmax(${Math.max(linePixels(line, screen), reservedHeight?.(subRef) ?? 0)}px, auto)`;
                    })
                    .join(" "),
                }}
              >
                {stack.rows.map((line, sub) => {
                  const subRef: LineRef = { y, at: stack.x, sub };
                  return (
                    <div key={`sub-${sub}`} className="grid-line grid-subrow" data-row={y} data-stack={`${y}.${stack.x}`} data-sub={sub} style={{ ...lineStyle(line, subRef), minHeight: undefined }}>
                      {cells(line, subRef, [])}
                      {lineChrome?.(subRef, line)}
                    </div>
                  );
                })}
              </div>
            ))}
            {lineChrome?.(ref, row)}
          </div>
        );
      })}
    </div>
  );
}

// How a placed element sizes in its cell (FLOW-461): it stretches to fill it,
// unless "Fill the whole space" is off (then its line's set height at least,
// FLOW-389) or it is folded (just its header; the rest of the cell stays empty).
export function fillStyle(item: { fill?: boolean }, grid: PageGridSpec, slot: LineRef, screen: number, folded: boolean) {
  if (folded) return { alignSelf: "start" } as const;
  if (item.fill !== false) return { alignSelf: "stretch" } as const;
  const row = grid.rows[slot.y];
  const line = slot.at !== undefined && slot.sub !== undefined ? row?.stacks.find((s) => s.x === slot.at)?.rows[slot.sub] : row;
  return { alignSelf: "start", minHeight: line ? linePixels(line, screen) : undefined } as const;
}
