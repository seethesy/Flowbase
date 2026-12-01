import { createContext, useContext, type CSSProperties, type ReactNode } from "react";
import { canReadField, type SourceKey } from "../../shared/fields";
import { layoutItemGone, type BoxGrid, type LayoutBox } from "../../shared/layout";
import { boxGridOf, gridTemplate, growingRowTemplate, keptPlace, keptTracks, rowPixels, type Rect } from "../../shared/page-grid";
import { usePermissions } from "../app/permissions";
import { readingOrder } from "../app/live-edit/layout-state";
import { styleClass, styleVars } from "../app/live-edit/layout-style-view";
import { useScreenHeight } from "../app/live-edit/screen-height";
import { FieldLabel, FieldValue } from "./layout-fields";
import { EventDocsRow } from "../features/events/event-docs";
import { usePageLayoutContext } from "../app/live-edit/layout-context";
import { LazyPageNote } from "../features/notes/lazy-page-note";

// Field boxes (label + value) and free-text boxes on a card's own grid
// (FLOW-255/256, FLOW-390), as everyone sees them: columns as shares of the
// card's width, each row its percentage of the screen height at least and
// growing to fit its boxes, so a value is never cut off (FLOW-389); a long
// value wraps. Phones keep the card's columns (FLOW-390 AC5). A viewer who
// can't read a field doesn't get its box; a row or column holding only such
// boxes collapses, like a page grid's (FLOW-320 A3).

// Gaps between a card grid's columns and rows, px (matches .layout-boxes).
export const BOX_COL_GAP = 12;
export const BOX_ROW_GAP = 8;

export function boxPosition(box: Rect): CSSProperties {
  return { gridColumn: `${box.x + 1} / span ${box.w}`, gridRow: `${box.y + 1} / span ${box.h}` };
}

// A field box's value in record Edit mode (FLOW-388): set by the record page
// around its cards, it turns each shown, editable field into its input, in the
// box where the field shows. Null outside Edit mode.
export type FieldEditor = (field: string) => ReactNode | null;
export const FieldEditorContext = createContext<{ source: SourceKey; editor: FieldEditor } | null>(null);

export function BoxContent({ box, source, row }: { box: LayoutBox; source: SourceKey; row: Record<string, unknown> | null }) {
  const editing = useContext(FieldEditorContext);
  const page = usePageLayoutContext();
  if (box.kind === "heading") return <h3 className="layout-box-heading">{box.text}</h3>;
  // FLOW-355: a note box is a notes doc in normal mode; live edit shows its text.
  if (box.kind === "note")
    return page && !page.editing && page.saved
      ? <LazyPageNote pageKey={page.pageKey} itemId={box.id} fallback={box.text ?? ""} className="layout-box-note" />
      : <p className="layout-box-note">{box.text}</p>;
  if (box.kind === "text") return <p className="layout-box-text">{box.text}</p>;
  if (source === "events" && box.field === "documents") return <EventDocsRow eventId={String(row?.id ?? "")} />;
  const input = editing && editing.source === source ? editing.editor(box.field!) : null;
  if (input)
    return (
      <div className="layout-box-input">
        <small>
          <FieldLabel source={source} field={box.field!} />
        </small>
        {input}
      </div>
    );
  return (
    <>
      <small>
        <FieldLabel source={source} field={box.field!} />
      </small>
      <strong>{row ? <FieldValue source={source} field={box.field!} row={row} /> : "—"}</strong>
    </>
  );
}

export function useVisibleBoxes(boxes: LayoutBox[], source: SourceKey) {
  const { actor } = usePermissions();
  return boxes.filter((box) => !layoutItemGone(box) && (box.kind !== "field" || (actor !== null && canReadField(actor, source, box.field!))));
}

export function BoxesView({
  boxes: container,
  source,
  row,
}: {
  // A card's boxes with their grid; a version 3 card's pixel boxes convert.
  boxes: { grid?: BoxGrid["grid"]; boxes: LayoutBox[] };
  source: SourceKey;
  row: Record<string, unknown> | null;
}) {
  const { grid, boxes } = boxGridOf(container);
  const visible = useVisibleBoxes(boxes, source);
  const screen = useScreenHeight();
  const kept = keptTracks(grid, boxes.filter((box) => !layoutItemGone(box)), visible);
  return (
    <div
      className="layout-boxes"
      style={{
        gridTemplateColumns: gridTemplate(kept.cols.map((index) => grid.cols[index])),
        gridTemplateRows: growingRowTemplate(rowPixels(kept.rows.map((index) => grid.rows[index]), screen)),
      }}
    >
      {readingOrder(visible).map((box) => (
        <div
          key={box.id}
          className={`layout-box layout-box--${box.kind} ${styleClass(box.style)}`}
          style={{ ...keptPlace(box, kept), ...styleVars(box.style) }}
          data-box-id={box.id}
        >
          <BoxContent box={box} source={source} row={row} />
        </div>
      ))}
    </div>
  );
}
