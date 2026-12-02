import { useState } from "react";
import { ChevronLeft, ChevronRight, Palette } from "lucide-react";
import type { BlockStyle, LayoutDoc, LayoutRow } from "../../../shared/layout";
import type { PageLayout } from "./layout-context";
import { DeleteLayoutButton, useDeletion } from "./layout-deletion";
import { inlineSpacing, StylePopover } from "./layout-style";

// A row item's live-edit controls (FLOW-432): move left or right within its
// row, style, delete. Edit chrome, so its wording isn't wrapped in <T>.
export default function RowItemChrome({
  layout,
  rowKey,
  item,
  order,
  live,
}: {
  layout: PageLayout;
  rowKey: string;
  item: { id: string; name: string };
  // Every item id in the row in its current order, and the ones not deleted.
  order: string[];
  live: string[];
}) {
  const [styling, setStyling] = useState(false);
  const deletion = useDeletion();
  const change = (edit: (row: LayoutRow) => LayoutRow) =>
    layout.update((doc: LayoutDoc) => ({ ...doc, rows: { ...doc.rows, [rowKey]: edit(doc.rows?.[rowKey] ?? {}) } }));
  const setItem = (values: { style?: BlockStyle; deleted?: ReturnType<typeof deletion> }) =>
    change((row) => ({ ...row, items: { ...row.items, [item.id]: { ...row.items?.[item.id], ...values } } }));
  const position = live.indexOf(item.id);
  const move = (step: -1 | 1) => {
    const other = live[position + step];
    if (!other) return;
    const next = [...order];
    const a = next.indexOf(item.id);
    const b = next.indexOf(other);
    [next[a], next[b]] = [next[b], next[a]];
    change((row) => ({ ...row, order: next }));
  };
  return (
    <span className="layout-row-chrome" onClick={(event) => event.stopPropagation()}>
      <button type="button" aria-label={`Move ${item.name} left`} title="Move left" disabled={position <= 0} onClick={() => move(-1)}>
        <ChevronLeft size={12} />
      </button>
      <button type="button" aria-label={`Move ${item.name} right`} title="Move right" disabled={position < 0 || position >= live.length - 1} onClick={() => move(1)}>
        <ChevronRight size={12} />
      </button>
      <button type="button" aria-label={`Style ${item.name}`} title="Style" onClick={() => setStyling(true)}>
        <Palette size={12} />
      </button>
      <DeleteLayoutButton name={item.name} onDelete={() => setItem({ deleted: deletion(item.name) })} />
      {styling && (
        <StylePopover
          style={layout.doc?.rows?.[rowKey]?.items?.[item.id]?.style}
          title={false}
          spacing={inlineSpacing}
          onChange={(style) => setItem({ style })}
          onClose={() => setStyling(false)}
        />
      )}
    </span>
  );
}
