import { lazy, Suspense, useState } from "react";
import { fieldDef, type SourceKey } from "../../../shared/fields";
import { boxGapOptions, type BoxGap, type BoxGrid, type CardConfig } from "../../../shared/layout";
import { boxGridOf, type GridResult } from "../../../shared/page-grid";
import { boxGridDoc, fromBoxGridDoc, type BoxGridDoc } from "../../../shared/page-grid-edit";
import { pct } from "./grid-canvas";
import { organizerShape, setOrganizerColumns, setOrganizerRows, setOrganizerWidths } from "../../../shared/organizer-grid";
import { Choice, Stepper } from "./inspector-controls";
import { variantNames } from "./text-variants";
import { useEditor } from "./editor-context";
import { cardSourceKey } from "../../../shared/card-source";

const CardGridEditor = lazy(() => import("./card-grid-editor"));

// FLOW-533: an organizer (a Fields card, or a built-in card showing boxes)
// keeps its own grid in its Layout tab, "Inside this organizer": Rows and
// Columns (steppers), each column's width in exact %, and the gap between
// boxes. Adding a row or column never removes a box; taking one away that
// holds a box is refused and names it. While the organizer or one of its
// boxes is selected the canvas draws its inner grid with the page grid's
// guides (OrganizerCanvas). Edit chrome: its wording isn't wrapped in <T>.

const gapNames: Record<BoxGap, string> = { compact: "Compact", fit: "Fit", spacious: "Spacious" };

// The organizer's boxes, its source and how to save them back.
export function organizerOf(card: CardConfig | null, recordSource: SourceKey | null) {
  if (!card || card.display.type !== "boxes") return null;
  return { container: boxGridOf(card.display), source: cardSourceKey(card, recordSource) };
}

export const boxNames = (container: BoxGrid, source: SourceKey | null) => (id: string) => {
  const box = container.boxes.find((each) => each.id === id);
  if (!box) return id;
  return box.kind === "field" ? ((source && fieldDef(source, box.field!)?.label) ?? box.field!) : variantNames[box.kind];
};

export function OrganizerGridPanel({ container, source, onChange }: { container: BoxGrid; source: SourceKey | null; onChange: (next: BoxGrid) => void }) {
  const editor = useEditor();
  const [message, setMessage] = useState({ text: "", refused: false });
  const doc = boxGridDoc(container);
  const names = boxNames(container, source);
  const shape = organizerShape(container.grid);
  const [widths, setWidths] = useState<string[] | null>(null);
  const shown = widths ?? shape.widths.map((width) => pct(width));
  const run = (result: GridResult<BoxGridDoc>) => {
    if (!result.ok) {
      setMessage({ text: result.reason, refused: true });
      editor?.announce(result.reason, true);
      return false;
    }
    onChange(fromBoxGridDoc(result.doc));
    setMessage({ text: result.outcome.message, refused: false });
    editor?.announce(result.outcome.message, false);
    return true;
  };
  const applyWidths = () => {
    const values = shown.map((text) => Math.round(Number(text.replace("%", "").trim()) * 100));
    if (values.some((value) => !Number.isFinite(value))) {
      setMessage({ text: "Give each column a width in %.", refused: true });
      return;
    }
    if (run(setOrganizerWidths(doc, values))) setWidths(null);
  };
  return (
    <section className="layout-organizer-grid" aria-label="Inside this organizer">
      <h4 className="layout-inspector-subhead">Inside this organizer</h4>
      <div className="layout-inspector-number">
        <span>Rows</span>
        <Stepper label="Rows" min={1} max={40} value={shape.rows} onChange={(rows) => run(setOrganizerRows(doc, rows, names))} />
      </div>
      <div className="layout-inspector-number">
        <span>Columns</span>
        <Stepper
          label="Columns"
          min={1}
          max={12}
          value={shape.cols ?? shape.widths.length}
          onChange={(cols) => {
            setWidths(null);
            run(setOrganizerColumns(doc, cols, names));
          }}
        />
      </div>
      {shape.cols === null && <p className="muted layout-inspector-hint">Its rows have different columns; Columns sets every row.</p>}
      <form
        className="layout-organizer-widths"
        aria-label="Column widths"
        onSubmit={(event) => {
          event.preventDefault();
          applyWidths();
        }}
      >
        <span>Column widths (%)</span>
        {shown.map((value, index) => (
          <input
            key={`${shown.length}-${index}`}
            aria-label={`Column ${index + 1} width (%)`}
            inputMode="decimal"
            size={4}
            value={value}
            onChange={(event) => setWidths(shown.map((each, i) => (i === index ? event.target.value : each)))}
          />
        ))}
        <button type="submit" className="layout-inspector-action">Apply widths</button>
      </form>
      <Choice
        label="Gap"
        value={container.gap ?? "fit"}
        options={boxGapOptions}
        names={gapNames}
        onChange={(gap) => {
          const next = { ...container };
          if (!gap || gap === "fit") delete next.gap;
          else next.gap = gap;
          onChange(next);
        }}
      />
      <p className={`layout-grid-message${message.refused ? " is-refused" : ""}`} role="status" aria-live="polite">
        {message.text}
      </p>
    </section>
  );
}

// The organizer's inner grid on the canvas while it (or one of its boxes) is
// selected: the card grid editor's guides, rows and cells, without its own
// add menus (the Content tab's "+ Add" and each empty cell's "+" add).
export const organizerGridLabel = (name: string) => `Inside ${name}`;
export function OrganizerCanvas({ name, title, container, source, onChange }: { name: string; title: string; container: BoxGrid; source: SourceKey; onChange: (next: BoxGrid) => void }) {
  return (
    <div className="layout-organizer-canvas">
      <Suspense fallback={null}>
        <CardGridEditor label={organizerGridLabel(name)} title={title || undefined} source={source} container={container} onChange={onChange} addFields={false} adds={false} />
      </Suspense>
    </div>
  );
}
