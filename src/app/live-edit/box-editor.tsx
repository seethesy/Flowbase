import { DeleteLayoutButton, useDeletion } from "./layout-deletion";
import { defaultNoteEditRoles } from "../../../shared/notes";
import { Dropdown } from "../../components/ui/Dropdown";
import { X } from "lucide-react";
import { fieldDef, readableFields, type SourceKey } from "../../../shared/fields";
import { layoutItemGone, textVariants, type BoxGrid, type LayoutBox } from "../../../shared/layout";
import { usePermissions } from "../permissions";
import { addBlock, boxGridDoc, emptySlots, fromBoxGridDoc, type Target } from "../../../shared/page-grid";

// Adding and removing boxes on a card's inner grid (FLOW-255/256): field boxes
// from the source's registry and free-text boxes (Heading, Text, Note). Edit
// chrome: its wording isn't wrapped in <T>.

export const variantNames: Record<(typeof textVariants)[number], string> = {
  heading: "Heading",
  text: "Text",
  note: "Note",
};

// A fresh id that no box or block uses yet.
export function newBoxId(prefix: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  for (let n = 1; ; n += 1) {
    const id = `${prefix}-${n}`;
    if (!used.has(id)) return id;
  }
}

// A card with no boxes yet (FLOW-390): one column, one row.
export const emptyBoxGrid = (): BoxGrid => ({ grid: { cols: [10000], rows: [600], regions: [] }, boxes: [] });

// Puts a box on the card's grid (FLOW-390): into the cell the Admin picked, or
// the first empty cell, or a new row at the bottom spanning every column.
// Unchanged when the grid is full (40 rows).
export function addBox(container: BoxGrid, box: LayoutBox, target?: Target): BoxGrid {
  const doc = boxGridDoc(container);
  const empty = emptySlots(doc)[0];
  const result = addBlock(doc, box, target ?? (empty ? { x: empty.x, y: empty.y } : "bottom"));
  return result.ok ? fromBoxGridDoc(result.doc) : container;
}
export const fieldBox = (boxes: LayoutBox[], field: string): LayoutBox => ({
  id: newBoxId("field", boxes.map((box) => box.id)), kind: "field", field, x: 0, y: 0, w: 1, h: 1,
});
// A note box's id is unique on the page too (FLOW-355: it names its notes doc),
// so it carries a time stamp; a new Note's doc is titled "Note" and every role
// may edit it.
export const textBox = (boxes: LayoutBox[], kind: (typeof textVariants)[number]): LayoutBox => ({
  id: newBoxId(kind === "note" ? `note-${Date.now().toString(36)}` : kind, boxes.map((box) => box.id)), kind, text: variantNames[kind], x: 0, y: 0, w: 1, h: 1,
  ...(kind === "note" && { noteTitle: "Note", editRoles: [...defaultNoteEditRoles] }),
});
export const addFieldBox = (container: BoxGrid, field: string, target?: Target) =>
  addBox(container, fieldBox(container.boxes, field), target);
export const addTextBox = (container: BoxGrid, kind: (typeof textVariants)[number], target?: Target) =>
  addBox(container, textBox(container.boxes, kind), target);

// The Add field menu: readable fields not yet on the card.
export function AddFieldMenu({
  source,
  boxes,
  onAdd,
}: {
  source: SourceKey;
  boxes: LayoutBox[];
  onAdd: (field: string) => void;
}) {
  const { actor } = usePermissions();
  const placed = new Set(boxes.flatMap((box) => (box.kind === "field" ? [box.field] : [])));
  const options = actor ? readableFields(actor, source).filter((field) => !placed.has(field.key)) : [];
  if (!options.length) return null;
  return (
    <Dropdown
      className="layout-add-field"
      aria-label="Add field"
      value=""
      onChange={(event) => {
        if (event.target.value) onAdd(event.target.value);
      }}
    >
      <option value="">Add field…</option>
      {options.map((field) => (
        <option key={field.key} value={field.key}>
          {field.label}
        </option>
      ))}
    </Dropdown>
  );
}

export function AddTextMenu({ onAdd }: { onAdd: (kind: (typeof textVariants)[number]) => void }) {
  return (
    <Dropdown
      className="layout-add-text"
      aria-label="Add text"
      value=""
      onChange={(event) => {
        if (event.target.value) onAdd(event.target.value as (typeof textVariants)[number]);
      }}
    >
      <option value="">Add text…</option>
      {textVariants.map((kind) => (
        <option key={kind} value={kind}>
          {variantNames[kind]}
        </option>
      ))}
    </Dropdown>
  );
}

// The box list of the card builder's Boxes display: add, edit text, remove.
export function BoxEditorList({
  source,
  container,
  onChange,
  textOnly = false,
}: {
  source: SourceKey;
  container: BoxGrid;
  onChange: (container: BoxGrid) => void;
  // The card builder picks field boxes in its Fields picker (FLOW-327): here
  // only text boxes are listed and added.
  textOnly?: boolean;
}) {
  const deletion = useDeletion();
  const boxes = container.boxes;
  const set = (next: LayoutBox[]) => onChange({ ...container, boxes: next });
  const remove = (id: string) => set(boxes.filter((box) => box.id !== id));
  return (
    <div className="layout-box-editor">
      <ul>
        {boxes.filter((box) => !layoutItemGone(box) && !(textOnly && box.kind === "field")).map((box) => (
          <li key={box.id}>
            {box.kind === "field" ? (
              <>
                <span>{fieldDef(source, box.field!)?.label ?? box.field}</span>
                <button type="button" className="layout-box-remove" aria-label={`Hide ${fieldDef(source, box.field!)?.label ?? box.field}`} onClick={() => remove(box.id)}>
                  <X size={14} />
                </button>
              </>
            ) : (
              <>
                <input
                  aria-label={`${variantNames[box.kind]} text`}
                  value={box.text ?? ""}
                  maxLength={2000}
                  onChange={(event) =>
                    set(boxes.map((b) => (b.id === box.id ? { ...b, text: event.target.value } : b)))
                  }
                />

              </>
            )}
            <DeleteLayoutButton name={box.kind === "field" ? (fieldDef(source, box.field!)?.label ?? box.field!) : variantNames[box.kind]}
              onDelete={() => set(boxes.map((b) => b.id === box.id ? { ...b, deleted: deletion(b.kind === "field" ? (fieldDef(source, b.field!)?.label ?? b.field!) : variantNames[b.kind]) } : b))} />
          </li>
        ))}
      </ul>
      <div className="layout-box-adds">
        {!textOnly && <AddFieldMenu source={source} boxes={boxes} onAdd={(field) => onChange(addFieldBox(container, field))} />}
        <AddTextMenu onAdd={(kind) => onChange(addTextBox(container, kind))} />
      </div>
    </div>
  );
}
