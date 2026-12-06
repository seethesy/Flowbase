import { DeleteLayoutButton, useDeletion } from "./layout-deletion";
import { defaultNoteEditRoles } from "../../../shared/notes";
import { Dropdown } from "../../components/ui/Dropdown";
import { X } from "lucide-react";
import { fieldDef, readableFields, type SourceKey } from "../../../shared/fields";
import { contentBoxKinds, layoutItemGone, type BoxGrid, type LayoutBox } from "../../../shared/layout";
import { usePermissions } from "../permissions";
import { variantNames } from "./text-variants";
import {
  NEW_BOX_ROW,
  newRow,
  type Target,
} from "../../../shared/page-grid";
import { MAX_GRID_ROWS, SHARE_TOTAL } from "../../../shared/grid-tracks";
import {
  addBlock,
  boxGridDoc,
  emptyBoxGrid,
  emptySlots,
  fromBoxGridDoc,
} from "../../../shared/page-grid-edit";

// Adding and removing boxes on a card's inner grid (FLOW-255/256): field boxes
// from the source's registry and free-text boxes (Heading, Text, Note). Edit
// chrome: its wording isn't wrapped in <T>.

export { variantNames };

// A fresh id that no box or block uses yet.
export function newBoxId(prefix: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  for (let n = 1; ; n += 1) {
    const id = `${prefix}-${n}`;
    if (!used.has(id)) return id;
  }
}

// A card with no boxes yet (FLOW-390): one column, one row.
export { emptyBoxGrid };

// Puts a box on the card's grid (FLOW-390): into the cell the Admin picked, or
// the first empty cell, or a new one-column row at the bottom.
// Unchanged when the grid is full (40 rows).
export function addBox(container: BoxGrid, box: LayoutBox, target?: Target): BoxGrid {
  const doc = boxGridDoc(container);
  const empty = emptySlots(doc)[0];
  const result = addBlock(doc, box, target ?? empty ?? "bottom");
  return result.ok ? fromBoxGridDoc(result.doc) : container;
}
// FLOW-581: content dropped on an organizer at its insertion line: a new
// one-column row before row `at` (the rows below move down one).
export function insertBoxRow(container: BoxGrid, box: LayoutBox, at: number): BoxGrid {
  const rows = [...container.grid.rows];
  if (rows.length >= MAX_GRID_ROWS) return addBox(container, box, "bottom");
  const y = Math.max(0, Math.min(at, rows.length));
  rows.splice(y, 0, newRow([SHARE_TOTAL], NEW_BOX_ROW));
  const moved = container.boxes.map((each) => (!each.removed && each.y >= y ? { ...each, y: each.y + 1 } : each));
  return { ...container, grid: { rows }, boxes: [...moved, { ...box, x: 0, y, w: 1, h: 1 }] };
}
export const fieldBox = (boxes: LayoutBox[], field: string): LayoutBox => ({
  id: newBoxId("field", boxes.map((box) => box.id)), kind: "field", field, x: 0, y: 0, w: 1, h: 1,
});
// New content's words (FLOW-529): its kind's name; a List starts with two items.
export const defaultContentText = (kind: (typeof contentBoxKinds)[number]) =>
  kind === "divider" ? "" : kind === "list" ? "First item\nSecond item" : variantNames[kind];
// A note box's id is unique on the page too (FLOW-355: it names its notes doc),
// so it carries a time stamp; a new Note's doc is titled "Note" and every role
// may edit it.
export const textBox = (boxes: LayoutBox[], kind: (typeof contentBoxKinds)[number]): LayoutBox => ({
  id: newBoxId(kind === "note" ? `note-${Date.now().toString(36)}` : kind, boxes.map((box) => box.id)), kind, text: defaultContentText(kind), x: 0, y: 0, w: 1, h: 1,
  ...(kind === "note" && { noteTitle: "Note", editRoles: [...defaultNoteEditRoles] }),
});
export const addFieldBox = (container: BoxGrid, field: string, target?: Target) =>
  addBox(container, fieldBox(container.boxes, field), target);
export const addTextBox = (container: BoxGrid, kind: (typeof contentBoxKinds)[number], target?: Target) =>
  addBox(container, textBox(container.boxes, kind), target);

// The Add field menu: readable fields not yet on the card.
export function AddFieldMenu({
  source,
  boxes,
  onAdd,
  allowedKeys,
}: {
  source: SourceKey;
  boxes: LayoutBox[];
  onAdd: (field: string) => void;
  allowedKeys?: readonly string[];
}) {
  const { actor } = usePermissions();
  const placed = new Set(boxes.flatMap((box) => (box.kind === "field" ? [box.field] : [])));
  const options = actor ? readableFields(actor, source).filter((field) => !placed.has(field.key) && (!allowedKeys || allowedKeys.includes(field.key))) : [];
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

export function AddTextMenu({ onAdd }: { onAdd: (kind: (typeof contentBoxKinds)[number]) => void }) {
  return (
    <Dropdown
      className="layout-add-text"
      aria-label="Add text"
      value=""
      onChange={(event) => {
        if (event.target.value) onAdd(event.target.value as (typeof contentBoxKinds)[number]);
      }}
    >
      <option value="">Add text…</option>
      {contentBoxKinds.map((kind) => (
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
