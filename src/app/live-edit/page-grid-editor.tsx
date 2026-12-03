import { lazy, Suspense, useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { defaultNoteEditRoles } from "../../../shared/notes";
import { BringToFront, EyeOff, Info, Lock, Move, Palette, Pencil, SendToBack, Smartphone, Unlock } from "lucide-react";
import { Dropdown } from "../../components/ui/Dropdown";
import { Button } from "../../components/ui/button";
import { builtinCard, layoutItemGone, MAX_BLOCKS, MAX_CARDS, recordPages, textVariants, type CardConfig, type LayoutBlock, type LayoutDoc } from "../../../shared/layout";
import {
  type GridDoc,
  type GridResult,
  type Slot,
  type Target,
} from "../../../shared/page-grid";
import {
  addBlock,
  emptySlots,
  restack,
  restoreBlock,
  setPlacement,
} from "../../../shared/page-grid-edit";
import { roles } from "../../../shared/access";
import { roleLabel } from "../../services/users";
import { blockFixedReason, fixedReasonText } from "../../../shared/layout-editability";
import { DeleteLayoutButton, useDeletion } from "./layout-deletion";
import { newBoxId, variantNames } from "./box-editor";
import { NoteSettings } from "./note-settings";
import type { BuiltinBlock, PageLayout } from "./layout-state";
import { styleClass, styleVars } from "./layout-style-view";
import { StylePopover } from "./layout-style";
import { BlockContent, blockName, GRID_GAP, GridNesting, useGridFrame } from "./page-grid";
import { GridCanvas, MiniToolbar, slotCrumbs, type ItemFrame } from "./grid-canvas";
import { EditorOwner, useEditor, type MiniAction, type Selection } from "./editor-context";
import { InspectorTabs } from "./inspector-tabs";
const DeletedItemsTray = lazy(() => import("./layout-deleted-tray").then((module) => ({ default: module.DeletedItemsTray })));
const CardBuilder = lazy(() => import("./card-builder").then((module) => ({ default: module.CardBuilder })));

// The page grid editor (FLOW-321; Workspace Builder FLOW-455/458). The page's
// grid is drawn exactly as view mode draws it (GridCanvas), with each row's
// guides; clicking an element selects it: an outline, the breadcrumb in the
// top bar, its mini toolbar (Edit, Move, Lock, Hide, Delete) and its
// inspector tabs. Every edit applies at once and Undo takes it back. Until
// the Add, Deleted and inspector panels land (FLOW-459, FLOW-465, FLOW-466),
// the bottom toolbar keeps Add card, Add text, Hidden items, Deleted items
// and Reset page layout, and the mini toolbar keeps Style and Hide on phone.
// Edit chrome wording isn't wrapped in <T>, as before.

// FLOW-363: a new card's heading starts as "Heading".
export const NEW_CARD_TITLE = "Heading";
const newCard = (record: boolean): CardConfig => ({
  title: NEW_CARD_TITLE,
  source: record ? { type: "record" } : { type: "list", list: "events" },
  filters: [],
  limit: 10,
  display: { type: "table", columns: [] },
});

// What an Add or Restore will put into the cell the Admin picks.
type Placing = { kind: "card" } | { kind: "text"; variant: (typeof textVariants)[number] } | { kind: "restore"; id: string; deleted: boolean };

export default function PageGridEditor({
  layout,
  doc,
  builtins,
  content,
}: {
  layout: PageLayout;
  doc: LayoutDoc;
  builtins: BuiltinBlock[];
  content: Map<string, ReactNode>;
}) {
  const nested = useContext(GridNesting);
  const frame = useGridFrame();
  const editor = useEditor();
  // The card being built: a new one (id null) going to `target`, or an existing
  // card block's. A built-in card's values (FLOW-279) are edited the same way.
  const [building, setBuilding] = useState<{ id: string | null; card: CardConfig; builtin?: boolean; target?: Target } | null>(null);
  const [styling, setStyling] = useState<string | null>(null);
  const deletion = useDeletion();
  const [tray, setTray] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [placing, setPlacing] = useState<Placing | null>(null);
  const [message, setMessage] = useState({ text: "", refused: false });
  const gridKey = `page:${layout.pageKey}`;
  const hidden = doc.blocks.filter((block) => !layoutItemGone(block) && block.kind === "builtin" && block.hidden);
  const cards = doc.blocks.filter((block) => !layoutItemGone(block) && block.kind === "card").length;
  const full = doc.blocks.filter((block) => !layoutItemGone(block)).length >= MAX_BLOCKS;
  const recordSource = recordPages[layout.pageKey]?.source ?? layout.record?.source ?? null;
  const names = (id: string) => {
    const block = doc.blocks.find((b) => b.id === id);
    return block ? blockName(block, builtins) : id;
  };
  const say = (text: string, refused = false) => {
    setMessage({ text, refused });
    editor?.announce(text, refused);
  };
  const commit = (next: LayoutDoc) => layout.update(() => next);
  const patch = (id: string, values: Partial<LayoutBlock>) =>
    commit({ ...doc, blocks: doc.blocks.map((block) => (block.id === id ? ({ ...block, ...values } as LayoutBlock) : block)) });
  const remove = (block: LayoutBlock) => {
    patch(block.id, { deleted: deletion(blockName(block, builtins)) });
    editor?.select(null);
  };
  const run = (result: GridResult<LayoutDoc>) => {
    if (!result.ok) {
      say(result.reason, true);
      return false;
    }
    commit(result.doc);
    say(result.outcome.message);
    return true;
  };

  // ---- Placement: Add card, Add text, Show and Restore -----------------------
  const startPlacing = (next: Placing) => {
    // No empty cell: straight into a new row at the bottom (FLOW-319 17).
    if (!emptySlots(doc).length) {
      place(next, "bottom");
      return;
    }
    setPlacing(next);
    say("Pick an empty cell, or a new row at the bottom. Esc cancels.");
  };
  const place = (what: Placing, target: Target) => {
    setPlacing(null);
    if (what.kind === "card") {
      setBuilding({ id: null, card: newCard(recordSource !== null), target });
      return;
    }
    if (what.kind === "text") {
      run(
        addBlock(
          doc,
          { kind: "text", id: newBoxId(what.variant, doc.blocks.map((block) => block.id)), variant: what.variant, text: variantNames[what.variant], x: 0, y: 0, w: 1, h: 1,
            // FLOW-355: a new Note's doc is titled "Note" and every role may edit it.
            ...(what.variant === "note" && { noteTitle: "Note", editRoles: [...defaultNoteEditRoles] }) },
          target,
          (id) => (id.startsWith(what.variant) ? variantNames[what.variant] : names(id)),
        ),
      );
      return;
    }
    run(restoreBlock(doc, what.id, target, names));
  };
  const restore = (id: string, deleted: boolean) => {
    const result = restoreBlock(doc, id, undefined, names);
    if (result.ok) run(result);
    else if (result.needsPlace) {
      say(result.reason);
      if (!emptySlots(doc).length) place({ kind: "restore", id, deleted }, "bottom");
      else setPlacing({ kind: "restore", id, deleted });
    } else say(result.reason, true);
  };

  // ---- Selection, mini toolbar and inspector ----------------------------------
  const selectionFor = (block: LayoutBlock, slot: Slot, crumbs: string[]): Selection => ({
    key: `block:${layout.pageKey}:${block.id}`,
    kind: "block",
    label: blockName(block, builtins),
    crumbs: [...crumbs, blockName(block, builtins)],
    gridKey,
    slot,
    parent: null,
  });
  const editAction = (block: LayoutBlock, name: string): MiniAction => {
    const base = { id: "edit", label: "Edit", name: `Edit ${name}`, icon: <Pencil size={14} aria-hidden="true" /> };
    if (block.kind === "card") return { ...base, onClick: () => setBuilding({ id: block.id, card: block.card }) };
    if (block.kind === "text")
      return { ...base, label: "Edit words", onClick: () => document.querySelector<HTMLTextAreaElement>(`[data-block-id="${block.id}"] textarea`)?.focus() };
    const card = builtinCard(layout.pageKey, block.id, block.data);
    if (card) return { ...base, onClick: () => setBuilding({ id: block.id, card, builtin: true }) };
    const reason = blockFixedReason(layout.pageKey, block.id);
    return { ...base, disabled: reason ? fixedReasonText(reason) : "This card's content is set by the page." };
  };
  const actionsFor = (block: LayoutBlock, name: string, frame: ItemFrame): MiniAction[] => {
    const locked = Boolean(block.locked);
    const lockedReason = `${name} is locked. Unlock it first.`;
    return [
      editAction(block, name),
      {
        id: "move",
        label: "Move",
        name: `Move ${name}`,
        icon: <Move size={14} aria-hidden="true" />,
        disabled: locked ? lockedReason : undefined,
        onPointerDown: (event) => frame.startMove(event),
        // A keyboard press picks it up; a pointer press already started a drag.
        onClick: (event) => {
          if (event.detail === 0) frame.pickUp();
        },
      },
      {
        id: "lock",
        label: locked ? "Unlock" : "Lock",
        name: `${locked ? "Unlock" : "Lock"} ${name}`,
        icon: locked ? <Unlock size={14} aria-hidden="true" /> : <Lock size={14} aria-hidden="true" />,
        pressed: locked,
        onClick: () => {
          patch(block.id, { locked: locked ? undefined : true });
          say(locked ? `${name} is unlocked.` : `${name} is locked: it can't be moved, resized or deleted until you unlock it.`);
        },
      },
      {
        id: "hide",
        label: "Hide",
        name: `Hide ${name}`,
        icon: <EyeOff size={14} aria-hidden="true" />,
        disabled: locked ? lockedReason : block.kind !== "builtin" ? "Only the page's own cards can be hidden; delete this one instead." : undefined,
        onClick: () => {
          patch(block.id, { hidden: true });
          editor?.select(null);
        },
      },
      // Until the inspector's Style and Visibility tabs (FLOW-459).
      { id: "style", label: "Style", name: `Style ${name}`, icon: <Palette size={14} aria-hidden="true" />, onClick: () => setStyling(block.id) },
      {
        id: "phone",
        label: "No phone",
        name: `Hide on phone: ${name}`,
        icon: <Smartphone size={14} aria-hidden="true" />,
        pressed: Boolean(block.hidePhone),
        onClick: () => patch(block.id, { hidePhone: block.hidePhone ? undefined : true }),
      },
      // FLOW-462: a free element's stacking order.
      ...(block.free ? restackActions(block, name, locked ? lockedReason : undefined) : []),
    ];
  };
  const restackActions = (block: LayoutBlock, name: string, disabled?: string): MiniAction[] => [
    {
      id: "forward",
      label: "Forward",
      name: `Bring ${name} forward`,
      icon: <BringToFront size={14} aria-hidden="true" />,
      disabled,
      onClick: () => run(restack(doc, block.id, "forward", names)),
    },
    {
      id: "back",
      label: "Back",
      name: `Send ${name} back`,
      icon: <SendToBack size={14} aria-hidden="true" />,
      disabled,
      onClick: () => run(restack(doc, block.id, "back", names)),
    },
  ];

  const selected = editor?.selection?.gridKey === gridKey && editor.selection.kind === "block"
    ? doc.blocks.find((block) => editor.selection!.key === `block:${layout.pageKey}:${block.id}`)
    : undefined;

  const renderAdd = (slot: Slot, close: () => void) => (
    <>
      <button type="button" role="menuitem" disabled={full || cards >= MAX_CARDS} onClick={() => { close(); place({ kind: "card" }, slot); }}>
        Card
      </button>
      {textVariants.map((variant) => (
        <button key={variant} type="button" role="menuitem" disabled={full} onClick={() => { close(); place({ kind: "text", variant }, slot); }}>
          {variantNames[variant]}
        </button>
      ))}
    </>
  );

  return (
    <div className={`page-grid-editing${nested ? " page-grid-editing--nested" : ""}`} data-page-layout={layout.pageKey}>
      <div className="layout-toolbar" role="toolbar" aria-label="Page layout">
        <Button
          disabled={full || cards >= MAX_CARDS}
          title={full ? `A page holds at most ${MAX_BLOCKS} blocks.` : cards >= MAX_CARDS ? `A page holds at most ${MAX_CARDS} cards.` : undefined}
          onClick={() => startPlacing({ kind: "card" })}
        >
          Add card
        </Button>
        <Dropdown
          aria-label="Add text"
          className="layout-add-text"
          value=""
          disabled={full}
          onChange={(event) => {
            if (event.target.value) startPlacing({ kind: "text", variant: event.target.value as (typeof textVariants)[number] });
          }}
        >
          <option value="">Add text…</option>
          {textVariants.map((variant) => (
            <option key={variant} value={variant}>
              {variantNames[variant]}
            </option>
          ))}
        </Dropdown>
        <div className="layout-tray">
          <Button variant="outline" className="layout-btn-accent" aria-expanded={tray} onClick={() => setTray(!tray)}>
            {`Hidden items (${hidden.length})`}
          </Button>
          {tray && (
            <div className="layout-tray-list" role="dialog" aria-label="Hidden items">
              {hidden.length === 0 ? (
                <p className="muted">Nothing is hidden.</p>
              ) : (
                <ul>
                  {hidden.map((block) => (
                    <li key={block.id}>
                      <span>{blockName(block, builtins)}</span>
                      <DeleteLayoutButton name={blockName(block, builtins)} onDelete={() => remove(block)} />
                      <Button
                        variant="ghost"
                        onClick={() => {
                          setTray(false);
                          restore(block.id, false);
                        }}
                      >
                        Show
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
        <Suspense fallback={null}><DeletedItemsTray onRestoreBlock={(id) => restore(id, true)} /></Suspense>
        {resetting ? (
          <span className="layout-confirm" role="alertdialog" aria-label="Reset page layout?">
            <span>Reset this page to its default layout? Custom cards, text and colors go too. Permanently removed built-in items return.</span>
            <Button
              variant="destructive"
              onClick={() => {
                layout.reset();
                setResetting(false);
              }}
            >
              Reset
            </Button>
            <Button variant="ghost" onClick={() => setResetting(false)}>
              Keep
            </Button>
          </span>
        ) : (
          <Button variant="ghost" className="layout-btn-muted" disabled={!layout.saved && !layout.dirty} onClick={() => setResetting(true)}>
            Reset page layout
          </Button>
        )}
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
      <GridCanvas<LayoutBlock>
        gridKey={gridKey}
        label="Page grid"
        main={!nested}
        doc={doc}
        commit={(next: GridDoc<LayoutBlock>) => commit(next as LayoutDoc)}
        names={names}
        screen={frame.screen}
        colGap={GRID_GAP}
        rowGap={GRID_GAP}
        className="page-grid page-grid-frame"
        rootRef={frame.ref}
        crumbs={[]}
        placing={Boolean(placing)}
        onPick={(slot) => placing && place(placing, slot)}
        renderAdd={renderAdd}
        selectionFor={selectionFor}
        onMessage={(text, refused) => setMessage({ text, refused })}
        renderItem={(block, item) => {
          const name = blockName(block, builtins);
          // FLOW-406: a block hidden from any role, Admin included, shows dimmed
          // with who it's hidden from; normal mode leaves it out for them.
          const hiddenFrom = block.kind !== "text" && block.visibleTo ? roles.filter((role) => !block.visibleTo!.includes(role)) : [];
          const fixed = block.kind === "builtin" ? blockFixedReason(layout.pageKey, block.id) : null;
          return (
            <div
              key={block.id}
              {...item.frameProps}
              className={`layout-block-frame ${styleClass(block.style)}${item.carried ? " is-carried" : ""}${hiddenFrom.length ? " is-hidden-from" : ""}`}
              data-hide-phone={block.hidePhone ? "true" : undefined}
              data-locked={block.locked ? "true" : undefined}
              data-fill={block.fill === false ? "false" : undefined}
              style={{ ...item.style, ...styleVars(block.style) }}
              data-block-id={block.id}
            >
              <span className="layout-block-tag" aria-hidden="true">
                {name}
                {block.locked && <span className="layout-locked-tag">Locked</span>}
              </span>
              {item.freeChrome}
              {hiddenFrom.length > 0 && (
                <span className="nav-hidden-badge layout-block-badge" title={`Hidden from: ${hiddenFrom.map(roleLabel).join(", ")}`}>
                  Hidden
                </span>
              )}
              {item.selected && (
                <MiniToolbar
                  name={name}
                  actions={actionsFor(block, name, item)}
                  extra={
                    <>
                      {/* FLOW-392 AC3: a card whose content can't change here says why. */}
                      {fixed && (
                        <span className="layout-fixed-note" role="note" tabIndex={0} aria-label={`${name}: ${fixedReasonText(fixed)}`}>
                          <Info size={14} aria-hidden="true" />
                          <span className="layout-fixed-note__text">{fixedReasonText(fixed)}</span>
                        </span>
                      )}
                      {block.locked ? (
                        <button type="button" className="layout-delete" aria-label={`Delete ${name}`} title={`${name} is locked. Unlock it first.`} disabled>
                          Delete
                        </button>
                      ) : (
                        <DeleteLayoutButton name={name} onDelete={() => remove(block)} />
                      )}
                    </>
                  }
                />
              )}
              {styling === block.id && (
                <StylePopover
                  style={block.style}
                  onChange={(style) => patch(block.id, { style })}
                  visibleTo={block.kind === "text" ? undefined : block.visibleTo}
                  onVisibleToChange={block.kind === "text" ? undefined : (visibleTo) => patch(block.id, { visibleTo })}
                  onClose={() => setStyling(null)}
                />
              )}
              <div className="layout-block-body">
                <EditorOwner.Provider value={{ crumbs: [...slotCrumbs(doc, item.slot), name], selection: selectionFor(block, item.slot, slotCrumbs(doc, item.slot)) }}>
                <GridNesting.Provider value={true}>
                  {block.kind === "text" ? (
                    <>
                      <textarea
                        className={`layout-text-input layout-text-input--${block.variant}`}
                        aria-label={`${variantNames[block.variant]} text`}
                        value={block.text}
                        maxLength={2000}
                        onChange={(event) => patch(block.id, { text: event.target.value })}
                      />
                      {/* FLOW-355: a Note is a notes doc; its text is the doc's first text. */}
                      {block.variant === "note" && (
                        <NoteSettings name={name} title={block.noteTitle} editRoles={block.editRoles} onChange={(change) => patch(block.id, change)} />
                      )}
                    </>
                  ) : block.kind === "builtin" && !content.has(block.id) && !block.data ? (
                    <p className="muted layout-absent-note">Not shown on this view.</p>
                  ) : (
                    <BlockContent pageKey={layout.pageKey} block={block} content={content} record={layout.record} />
                  )}
                </GridNesting.Provider>
                </EditorOwner.Provider>
              </div>
            </div>
          );
        }}
      />
      {/* The selected card's inspector tabs, drawn in the shell's inspector frame (FLOW-455). */}
      {selected && editor?.inspectorHost &&
        createPortal(
          <InspectorTabs
            name={blockName(selected, builtins)}
            fill={selected.fill !== false}
            onFill={(fill) => patch(selected.id, { fill: fill ? undefined : false })}
            locked={Boolean(selected.locked)}
            onLock={(locked) => patch(selected.id, { locked: locked ? true : undefined })}
            onEdit={editAction(selected, blockName(selected, builtins)).disabled ? undefined : editAction(selected, blockName(selected, builtins)).onClick as () => void}
            onStyle={() => setStyling(selected.id)}
            hidePhone={Boolean(selected.hidePhone)}
            onHidePhone={(on) => patch(selected.id, { hidePhone: on ? true : undefined })}
            free={Boolean(selected.free)}
            onFree={(free) => run(setPlacement(doc, selected.id, free, names))}
            onRestack={(direction) => run(restack(doc, selected.id, direction, names))}
          />,
          editor.inspectorHost,
        )}
      {/* Room to scroll the last row out from under the fixed toolbar; below the frame, so it never moves it. */}
      {!nested && <div className="layout-toolbar-spacer" aria-hidden="true" />}
      {building && (
        <Suspense fallback={null}>
          <CardBuilder
            initial={building.card}
            recordSource={recordSource}
            record={layout.record ? { source: layout.record.source, id: layout.record.id } : null}
            lockSource={building.builtin}
            isNew={!building.id}
            onReset={
              building.builtin && building.id
                ? () => {
                    patch(building.id!, { data: undefined });
                    setBuilding(null);
                  }
                : undefined
            }
            onCancel={() => setBuilding(null)}
            onDone={(card) => {
              if (building.builtin && building.id)
                patch(building.id, { data: { filters: card.filters, sort: card.sort, limit: card.limit, display: card.display } });
              else if (building.id) patch(building.id, { card });
              else {
                const id = newBoxId("card", doc.blocks.map((block) => block.id));
                run(addBlock(doc, { kind: "card", id, card, x: 0, y: 0, w: 1, h: 1 }, building.target ?? "bottom", (other) => (other === id ? card.title : names(other))));
              }
              setBuilding(null);
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
