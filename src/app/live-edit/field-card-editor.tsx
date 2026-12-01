import { lazy, Suspense, type ReactNode } from "react";
import { fieldRegistry, type SourceKey } from "../../../shared/fields";
import { layoutItemGone, type BoxGrid } from "../../../shared/layout";
import { Section } from "../../components/shared";
import { Button } from "../../components/ui/button";
import { usePageLayoutContext } from "./layout-state";
const CardGridEditor = lazy(() => import("./card-grid-editor"));

// A field card in live edit (FLOW-255, FLOW-390): the card's own grid, edited
// like the page grid. Required fields can't be hidden or deleted. Edit chrome
// wording isn't wrapped in <T>.
export default function FieldCardEditor({
  cardKey,
  source,
  row,
  title,
  container,
  custom,
}: {
  cardKey: string;
  source: SourceKey;
  row: Record<string, unknown>;
  title: ReactNode;
  container: BoxGrid;
  custom: boolean;
}) {
  const layout = usePageLayoutContext()!;
  const required = new Set(fieldRegistry[source].fields.filter((field) => field.required).map((field) => field.key));
  const set = (next: BoxGrid) => layout.update((doc) => ({ ...doc, fieldBoxes: { ...doc.fieldBoxes, [cardKey]: next } }));
  const reset = () =>
    layout.update((doc) => {
      // Reset fields must not resurrect tombstoned boxes. Only a page reset does.
      if (container.boxes.some(layoutItemGone)) return doc;
      const fieldBoxes = { ...doc.fieldBoxes };
      delete fieldBoxes[cardKey];
      return { ...doc, fieldBoxes };
    });
  return (
    <Section title={title}>
      <div className="layout-field-card editing" data-field-card={cardKey}>
        <Suspense fallback={<div className="skeleton" role="status" aria-label="Loading field editor" />}>
          <CardGridEditor
            label={`Fields of ${cardKey}`}
            source={source}
            container={container}
            onChange={set}
            row={row}
            required={required}
            actions={
              <Button variant="ghost" disabled={!custom || container.boxes.some(layoutItemGone)} onClick={reset}>
                Reset fields
              </Button>
            }
          />
        </Suspense>
      </div>
    </Section>
  );
}
