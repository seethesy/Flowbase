import { useState, type ReactNode } from "react";
import { BringToFront, EyeOff, Lock, Move, Pencil, SendToBack, Unlock } from "lucide-react";
import { fieldDef, type SourceKey } from "../../../shared/fields";
import { layoutItemGone, recordPages, textVariants, type BoxGrid, type LayoutBox } from "../../../shared/layout";
import { NoteSettings } from "./note-settings";
import {
  slotOf,
  type GridDoc,
  type GridResult,
  type Slot,
  type Target,
} from "../../../shared/page-grid";
import {
  addBlock,
  boxGridDoc,
  emptySlots,
  fromBoxGridDoc,
  restack,
  setPlacement,
} from "../../../shared/page-grid-edit";
import { Button } from "../../components/ui/button";
import { BoxContent, BOX_COL_GAP, BOX_ROW_GAP } from "../../components/layout-boxes";
import { AddFieldMenu, AddTextMenu, fieldBox, textBox, variantNames } from "./box-editor";
import { DeleteLayoutButton, useDeletion } from "./layout-deletion";
import { styleClass, styleVars } from "./layout-style-view";
import { StylePanel } from "./layout-style";
import { useScreenHeight } from "./screen-height";
import { usePageLayoutContext } from "./layout-context";
import { GridCanvas, MiniToolbar, type ItemFrame } from "./grid-canvas";
import { useEditor, useEditorOwner, type MiniAction, type Selection } from "./editor-context";
import { InspectorCheck, InspectorPortal, VisibilityPanel } from "./inspector-tabs";
import { LayoutPanel } from "./layout-panel";
import { ConditionalTag, ShowWhenEditor } from "./show-when-editor";

// A card's grid editor (FLOW-390, version 5 FLOW-454/458): the page grid's
// editing for the boxes inside a card. Each card row has its own columns and
// height, sized by its guides (drag, arrow keys or an exact percentage); a
// cell can be split into a stack from the Grid panel, which edits this card's
// grid while one of its boxes is selected. Each box sits in one cell, merged
// area or stack row and fills it (FLOW-461). Add field and Add text ask for an
// empty cell or "New row at bottom"; "+" in an empty cell adds there. Every
// edit applies at once; Undo takes it back (FLOW-455). A selected box's
// inspector (FLOW-459): Content (its label, or its words and a Note's doc
// settings), Layout, Style and Visibility. Edit chrome wording isn't wrapped
// in <T>.

type Placing = { kind: "field"; field: string } | { kind: "text"; variant: (typeof textVariants)[number] };
type Doc = GridDoc<LayoutBox>;

export default function CardGridEditor({
  label,
  source,
  container,
  onChange,
  row = null,
  addFields = true,
  actions,
  renderField,
  allowedFields,
}: {
  // The card's name for keyboard users ("Fields of Event details").
  label: string;
  source: SourceKey;
  // Every box, deleted ones included, with the card's grid.
  container: BoxGrid;
  onChange: (next: BoxGrid) => void;
  // The record whose values the field boxes show, or null (a card builder).
  row?: Record<string, unknown> | null;
  // Add field in the toolbar (a card builder picks fields in its Fields list).
  addFields?: boolean;
  // More toolbar buttons (Reset fields).
  actions?: ReactNode;
  renderField?: (field: string) => ReactNode;
  allowedFields?: readonly string[];
}) {
  const doc: Doc = boxGridDoc(container);
  const deletion = useDeletion();
  const screen = useScreenHeight();
  const editor = useEditor();
  const owner = useEditorOwner();
  const pageKey = usePageLayoutContext()?.pageKey ?? "builder";
  // FLOW-469: a box's conditions read the record of a record page.
  const conditionSource = recordPages[pageKey]?.source ?? null;
  const gridKey = `card:${pageKey}:${label}`;
  const [placing, setPlacing] = useState<Placing | null>(null);
  const [message, setMessage] = useState({ text: "", refused: false });

  const name = (id: string) => {
    const box = doc.blocks.find((b) => b.id === id);
    if (!box) return id;
    return box.kind === "field" ? (fieldDef(source, box.field!)?.label ?? box.field!) : variantNames[box.kind];
  };
  const say = (text: string, refused = false) => {
    setMessage({ text, refused });
    editor?.announce(text, refused);
  };
  const commit = (next: Doc) => onChange(fromBoxGridDoc(next));
  const patch = (id: string, values: Partial<LayoutBox>) =>
    commit({ ...doc, blocks: doc.blocks.map((box) => (box.id === id ? { ...box, ...values } : box)) });
  const run = (result: GridResult<Doc>) => {
    if (!result.ok) {
      say(result.reason, true);
      return;
    }
    commit(result.doc);
    say(result.outcome.message);
  };

  // ---- Add field and Add text: into an empty cell or a new row at the bottom ----
  const place = (what: Placing, target: Target) => {
    setPlacing(null);
    const box = what.kind === "field" ? fieldBox(doc.blocks, what.field) : textBox(doc.blocks, what.variant);
    const added = what.kind === "field" ? (fieldDef(source, what.field)?.label ?? what.field) : variantNames[what.variant];
    run(addBlock(doc, box, target, (id) => (id === box.id ? added : name(id))));
  };
  const startPlacing = (next: Placing) => {
    if (!emptySlots(doc).length) {
      place(next, "bottom");
      return;
    }
    setPlacing(next);
    say("Pick an empty cell, or a new row at the bottom. Esc cancels.");
  };

  const selectionFor = (box: LayoutBox, slot: Slot, crumbs: string[]): Selection => ({
    key: `box:${gridKey}:${box.id}`,
    kind: "box",
    label: name(box.id),
    crumbs: [...crumbs, name(box.id)],
    gridKey,
    slot,
    parent: owner.selection,
  });
  // A field box's Hide: its cell is left empty; Add field brings it back.
  const hide = (box: LayoutBox) => {
    commit({ ...doc, blocks: doc.blocks.filter((b) => b.id !== box.id) });
    editor?.select(owner.selection);
  };
  const remove = (box: LayoutBox) => patch(box.id, { deleted: deletion(name(box.id)) });
  const actionsFor = (box: LayoutBox, boxName: string, frame: ItemFrame): MiniAction[] => {
    const locked = Boolean(box.locked);
    const lockedReason = `${boxName} is locked. Unlock it first.`;
    return [
      ...(box.kind !== "field"
        ? [{
            id: "edit",
            label: "Edit words",
            name: `Edit ${boxName}`,
            icon: <Pencil size={14} aria-hidden="true" />,
            onClick: () => document.querySelector<HTMLTextAreaElement>(`[data-grid-key="${CSS.escape(gridKey)}"] [data-box-id="${box.id}"] textarea`)?.focus(),
          }]
        : []),
      {
        id: "move",
        label: "Move",
        name: `Move ${boxName}`,
        icon: <Move size={14} aria-hidden="true" />,
        disabled: locked ? lockedReason : undefined,
        onPointerDown: (event) => frame.startMove(event),
        onClick: (event) => {
          if (event.detail === 0) frame.pickUp();
        },
      },
      {
        id: "lock",
        label: locked ? "Unlock" : "Lock",
        name: `${locked ? "Unlock" : "Lock"} ${boxName}`,
        icon: locked ? <Unlock size={14} aria-hidden="true" /> : <Lock size={14} aria-hidden="true" />,
        pressed: locked,
        onClick: () => patch(box.id, { locked: locked ? undefined : true }),
      },
      ...(box.kind === "field"
        ? [{
            id: "hide",
            label: "Hide",
            name: `Hide ${boxName}`,
            icon: <EyeOff size={14} aria-hidden="true" />,
            disabled: locked ? lockedReason : undefined,
            onClick: () => hide(box),
          }]
        : []),
      // FLOW-462: a free box's stacking order.
      ...(box.free
        ? [
            {
              id: "forward",
              label: "Forward",
              name: `Bring ${boxName} forward`,
              icon: <BringToFront size={14} aria-hidden="true" />,
              disabled: locked ? lockedReason : undefined,
              onClick: () => run(restack(doc, box.id, "forward", name)),
            },
            {
              id: "back",
              label: "Back",
              name: `Send ${boxName} back`,
              icon: <SendToBack size={14} aria-hidden="true" />,
              disabled: locked ? lockedReason : undefined,
              onClick: () => run(restack(doc, box.id, "back", name)),
            },
          ]
        : []),
    ];
  };
  const selected = editor?.selection?.gridKey === gridKey && editor.selection.kind === "box"
    ? doc.blocks.find((box) => editor.selection!.key === `box:${gridKey}:${box.id}`)
    : undefined;

  const inspectorFor = (box: LayoutBox) => {
    const boxName = name(box.id);
    const lockedReason = box.locked ? `${boxName} is locked. Unlock it first.` : undefined;
    return (
      <InspectorPortal
        name={boxName}
        tabs={{
          content:
            box.kind === "field" ? (
              <InspectorCheck
                label="Show the field's label"
                checked={!box.labelHidden}
                onChange={(shown) => patch(box.id, { labelHidden: shown ? undefined : true })}
              />
            ) : (
              <>
                <label className="form-field">
                  <span>Words</span>
                  <textarea aria-label={`${boxName} words`} value={box.text ?? ""} maxLength={2000} rows={3} onChange={(event) => patch(box.id, { text: event.target.value })} />
                </label>
                {box.kind === "note" && (
                  <NoteSettings name={boxName} title={box.noteTitle} editRoles={box.editRoles} onChange={(change) => patch(box.id, change)} />
                )}
              </>
            ),
          layout: (
            <LayoutPanel
              doc={doc}
              slot={slotOf(box)}
              run={run}
              fill={box.fill !== false}
              onFill={(fill) => patch(box.id, { fill: fill ? undefined : false })}
              locked={Boolean(box.locked)}
              onLock={(on) => patch(box.id, { locked: on ? true : undefined })}
              free={Boolean(box.free)}
              onFree={(free) => run(setPlacement(doc, box.id, free, name))}
              onRestack={(direction) => run(restack(doc, box.id, direction, name))}
            />
          ),
          style: <StylePanel kind="box" style={box.style} onChange={(style) => patch(box.id, { style })} />,
          visibility: (
            <VisibilityPanel
              name={boxName}
              note={`${boxName} shows to everyone who can see this card.`}
              onHide={box.kind === "field" ? () => hide(box) : undefined}
              hideDisabled={lockedReason}
              onDelete={() => remove(box)}
              deleteDisabled={lockedReason}
              extra={conditionSource && <ShowWhenEditor source={conditionSource} conditions={box.showWhen} onChange={(showWhen) => patch(box.id, { showWhen })} />}
            />
          ),
        }}
      />
    );
  };

  return (
    <div className="layout-card-grid" role="group" aria-label={label}>
      <div className="layout-card-grid-toolbar" role="toolbar" aria-label={`${label}: layout`}>
        {addFields && <AddFieldMenu source={source} boxes={doc.blocks.filter((box) => !layoutItemGone(box))} allowedKeys={allowedFields} onAdd={(field) => startPlacing({ kind: "field", field })} />}
        <AddTextMenu onAdd={(variant) => startPlacing({ kind: "text", variant })} />
        {actions}
        {placing && (
          <span className="layout-picker" role="group" aria-label="Where it goes">
            <span>Pick an empty cell, or</span>
            <Button variant="outline" onClick={() => place(placing, "bottom")}>
              New row at bottom
            </Button>
            <Button variant="ghost" onClick={() => setPlacing(null)}>
              Cancel
            </Button>
          </span>
        )}
        <p className={`layout-grid-message${message.refused ? " is-refused" : ""}`} role="status" aria-live="polite">
          {message.text}
        </p>
      </div>
      <div className="layout-card-grid-area">
        <GridCanvas<LayoutBox>
          gridKey={gridKey}
          label={`${label}: grid`}
          main={false}
          doc={doc}
          commit={commit}
          names={name}
          screen={screen}
          colGap={BOX_COL_GAP}
          rowGap={BOX_ROW_GAP}
          className="layout-boxes layout-card-grid-frame"
          crumbs={owner.crumbs}
          parentSelection={owner.selection}
          placing={Boolean(placing)}
          onPick={(slot) => placing && place(placing, slot)}
          renderAdd={(slot, close) => (
            <>
              {textVariants.map((variant) => (
                <button key={variant} type="button" role="menuitem" onClick={() => { close(); place({ kind: "text", variant }, slot); }}>
                  {variantNames[variant]}
                </button>
              ))}
            </>
          )}
          selectionFor={selectionFor}
          onMessage={(text, refused) => setMessage({ text, refused })}
          renderItem={(box, item) => {
            const boxName = name(box.id);
            return (
              <div
                key={box.id}
                {...item.frameProps}
                className={`layout-card-box-frame${item.carried ? " is-carried" : ""}`}
                style={item.style}
                data-box-id={box.id}
                data-locked={box.locked ? "true" : undefined}
                data-fill={box.fill === false ? "false" : undefined}
              >
                {item.freeChrome}
                <ConditionalTag source={conditionSource} conditions={box.showWhen} />
                {item.selected && (
                  <MiniToolbar
                    name={boxName}
                    actions={actionsFor(box, boxName, item)}
                    extra={
                      box.locked ? (
                        <button type="button" className="layout-delete" aria-label={`Delete ${boxName}`} title={`${boxName} is locked. Unlock it first.`} disabled>
                          Delete
                        </button>
                      ) : (
                        <DeleteLayoutButton name={boxName} onDelete={() => remove(box)} />
                      )
                    }
                  />
                )}
                <div className={`layout-box layout-box--${box.kind} ${styleClass(box.style)}`} style={styleVars(box.style)}>
                  {box.kind === "field" ? (
                    renderField ? renderField(box.field!) : <BoxContent box={box} source={source} row={row} />
                  ) : (
                    <textarea
                      className={`layout-text-input layout-text-input--${box.kind}`}
                      aria-label={`${boxName} text`}
                      value={box.text ?? ""}
                      maxLength={2000}
                      rows={box.kind === "heading" ? 1 : 2}
                      onChange={(event) => patch(box.id, { text: event.target.value })}
                    />
                  )}
                </div>
              </div>
            );
          }}
        />
      </div>
      {selected && inspectorFor(selected)}
    </div>
  );
}
