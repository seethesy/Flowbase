import { lazy, Suspense, useContext, useState, type ReactNode } from "react";
import { defaultNoteEditRoles } from "../../../shared/notes";
import { AlignHorizontalJustifyStart, BringToFront, EyeOff, Info, Lock, Move, Pencil, SendToBack, Unlock } from "lucide-react";
import { Dropdown } from "../../components/ui/Dropdown";
import { Button } from "../../components/ui/button";
import { builtinCard, layoutItemGone, MAX_BLOCKS, MAX_CARDS, recordPages, textVariants, type CardConfig, type LayoutBlock, type LayoutDoc } from "../../../shared/layout";
import {
  getLine,
  slotOf,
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
import { fieldRegistry, type SourceKey } from "../../../shared/fields";
import { roleLabel } from "../../services/users";
import { blockFixedReason, fixedReasonText } from "../../../shared/layout-editability";
import { DeleteLayoutButton, useDeletion } from "./layout-deletion";
import { newBoxId, variantNames } from "./box-editor";
import { NoteSettings } from "./note-settings";
import type { BuiltinBlock, PageLayout } from "./layout-state";
import { styleClass, styleVars } from "./layout-style-view";
import { StylePanel, stylePresets } from "./layout-style";
import { BlockContent, blockName, GRID_GAP, GridNesting, useGridFrame } from "./page-grid";
import { GridCanvas, lineCrumb, MiniToolbar, slotCrumbs, type ItemFrame } from "./grid-canvas";
import { EditorOwner, useEditor, type MiniAction, type Selection } from "./editor-context";
import { FoldSettings, InspectorCheck, InspectorPortal, VisibilityPanel, VisibleToChecks } from "./inspector-tabs";
import { alignFree, alignProblem, applyStyleChange, distributeFree, lockedText, matchSize, sharedStyle, sharedValue, type AlignEdge, type GroupResult } from "../../../shared/multi-select";
import { ConditionalTag, ShowWhenEditor } from "./show-when-editor";
import { BlockFoldConfigContext } from "../../components/shared/card-fold";
import { LayoutPanel } from "./layout-panel";
import { tableName } from "./table-layout";
const DeletedItemsTray = lazy(() => import("./layout-deleted-tray").then((module) => ({ default: module.DeletedItemsTray })));
const CardContent = lazy(() => import("./card-builder").then((module) => ({ default: module.CardContent })));

// The page grid editor (FLOW-321; Workspace Builder FLOW-455/458). The page's
// grid is drawn exactly as view mode draws it (GridCanvas), with each row's
// guides; clicking an element selects it: an outline, the breadcrumb in the
// top bar, its mini toolbar (Edit, Move, Lock, Hide, Delete) and its
// inspector tabs (FLOW-459: Content, Layout, Style, Visibility; they replace
// the card builder drawer, the Style popover, the block bar's Style and No
// phone buttons, and the Note settings). Every edit applies at once and Undo
// takes it back. Until the Add and Deleted panels land (FLOW-465, FLOW-466),
// the bottom toolbar keeps Add card, Add text, Hidden items, Deleted items
// and Reset page layout. Edit chrome wording isn't wrapped in <T>.

// FLOW-363: a new card's heading starts as "Heading". FLOW-459: a new card goes
// on the page at once, showing its source's name field, selected with its
// Content tab open.
export const NEW_CARD_TITLE = "Heading";
const newCard = (recordSource: SourceKey | null): CardConfig => ({
  title: NEW_CARD_TITLE,
  source: recordSource ? { type: "record" } : { type: "list", list: "events" },
  filters: [],
  limit: 10,
  display: { type: "table", columns: [{ key: fieldRegistry[recordSource ?? "events"].titleField }] },
});
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
// A hidden element's name in Hidden items, from its id ("new-event": "New event").
const idName = (id: string) => {
  const words = (id.split(".").pop() ?? id).replace(/[-_]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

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
  const deletion = useDeletion();
  const [tray, setTray] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [placing, setPlacing] = useState<Placing | null>(null);
  const [message, setMessage] = useState({ text: "", refused: false });
  const gridKey = `page:${layout.pageKey}`;
  const hidden = doc.blocks.filter((block) => !layoutItemGone(block) && block.kind === "builtin" && block.hidden);
  // FLOW-480: hidden tables, filter bars and row items (buttons) on this page.
  const hiddenElements = [
    ...Object.entries(doc.tables).flatMap(([key, table]) =>
      table.hidden && !layoutItemGone(table)
        ? [{ key: `table/${key}`, name: tableName(key), show: () => commit({ ...doc, tables: { ...doc.tables, [key]: { ...table, hidden: undefined } } }) }]
        : []),
    ...Object.entries(doc.rows ?? {}).flatMap(([rowKey, row]) => [
      ...(row.hidden ? [{ key: `row/${rowKey}`, name: "Filter bar", show: () => commit({ ...doc, rows: { ...doc.rows, [rowKey]: { ...row, hidden: undefined } } }) }] : []),
      ...Object.entries(row.items ?? {}).flatMap(([id, item]) =>
        item.hidden && !layoutItemGone(item)
          ? [{
              key: `item/${rowKey}/${id}`,
              name: idName(id),
              show: () => commit({ ...doc, rows: { ...doc.rows, [rowKey]: { ...row, items: { ...row.items, [id]: { ...item, hidden: undefined } } } } }),
            }]
          : []),
    ]),
  ];
  const hiddenCount = hidden.length + hiddenElements.length;
  const cards = doc.blocks.filter((block) => !layoutItemGone(block) && block.kind === "card").length;
  const full = doc.blocks.filter((block) => !layoutItemGone(block)).length >= MAX_BLOCKS;
  const recordSource = recordPages[layout.pageKey]?.source ?? layout.record?.source ?? null;
  // FLOW-469: conditions read the record of a record page (the server checks the same).
  const conditionSource = recordPages[layout.pageKey]?.source ?? null;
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
      const card = newCard(recordSource);
      const id = newBoxId("card", doc.blocks.map((block) => block.id));
      const result = addBlock(doc, { kind: "card", id, card, x: 0, y: 0, w: 1, h: 1 }, target, (other) => (other === id ? card.title : names(other)));
      if (run(result) && result.ok) {
        const added = result.doc.blocks.find((block) => block.id === id);
        if (added) {
          editor?.select(selectionFor(added, slotOf(added), slotCrumbs(result.doc, slotOf(added)), result.doc));
          editor?.showInspector("content");
        }
      }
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
  // A block's row: Esc from a block selects it (FLOW-480 AC4).
  const rowSelection = (slot: Slot, on: LayoutDoc): Selection | null => {
    const line = getLine(on.grid, { y: slot.y });
    if (!line) return null;
    return {
      key: `row:${gridKey}:${slot.y}`,
      kind: "row",
      label: `Row ${slot.y + 1}`,
      crumbs: [lineCrumb({ y: slot.y }, line)],
      gridKey,
      slot: { y: slot.y, x: 0, w: line.cols.length },
      parent: null,
    };
  };
  const selectionFor = (block: LayoutBlock, slot: Slot, crumbs: string[], on: LayoutDoc = doc): Selection => ({
    key: `block:${layout.pageKey}:${block.id}`,
    kind: "block",
    label: blockName(block, builtins),
    crumbs: [...crumbs, blockName(block, builtins)],
    gridKey,
    slot,
    parent: rowSelection(slot, on),
  });
  const editAction = (block: LayoutBlock, name: string): MiniAction => {
    const base = { id: "edit", label: "Edit", name: `Edit ${name}`, icon: <Pencil size={14} aria-hidden="true" /> };
    if (block.kind === "text")
      return { ...base, label: "Edit words", onClick: () => document.querySelector<HTMLTextAreaElement>(`[data-block-id="${block.id}"] textarea`)?.focus() };
    if (block.kind === "card" || builtinCard(layout.pageKey, block.id, block.data)) return { ...base, onClick: () => editor?.showInspector("content") };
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


  // ---- Several selected (FLOW-467) ---------------------------------------------
  // Blocks of this grid picked with Shift-click or Ctrl/Cmd+A, in the order
  // picked (the first is the anchor for Same width / Same height). Each action
  // is one change, so one Undo takes it back; locked blocks are skipped by
  // align and delete, and the message counts them.
  const groupBlocks = (editor?.group ?? [])
    .filter((each) => each.gridKey === gridKey)
    .map((each) => doc.blocks.find((block) => each.key === `block:${layout.pageKey}:${block.id}`))
    .filter((block): block is LayoutBlock => Boolean(block));
  const grouped = groupBlocks.length >= 2;
  const groupName = `${groupBlocks.length} selected`;
  const groupIds = groupBlocks.map((block) => block.id);
  const groupUnlocked = groupBlocks.filter((block) => !block.locked);
  const groupSkipped = groupBlocks.length - groupUnlocked.length;
  const skippedNote = groupSkipped ? ` ${capitalize(lockedText(groupSkipped))}.` : "";
  const plural = (count: number) => `${count} item${count === 1 ? "" : "s"}`;
  const patchMany = (ids: string[], change: (block: LayoutBlock) => LayoutBlock) => {
    const set = new Set(ids);
    commit({ ...doc, blocks: doc.blocks.map((block) => (set.has(block.id) ? change(block) : block)) });
  };
  const groupAllLocked = groupBlocks.every((block) => block.locked);
  const groupLock = () => {
    patchMany(groupIds, (block) => ({ ...block, locked: groupAllLocked ? undefined : true }) as LayoutBlock);
    say(groupAllLocked ? `Unlocked ${plural(groupBlocks.length)}.` : `Locked ${plural(groupBlocks.length)}: they can't be moved, resized or deleted until you unlock them.`);
  };
  // Hide: only the page's own cards can be hidden, so only when all are.
  const groupHideReason = groupBlocks.some((block) => block.kind !== "builtin")
    ? "Only the page's own cards can be hidden; a custom card or text in the selection can't."
    : !groupUnlocked.length ? "Every selected card is locked. Unlock them first." : undefined;
  const groupHide = () => {
    patchMany(groupUnlocked.map((block) => block.id), (block) => ({ ...block, hidden: true }) as LayoutBlock);
    editor?.select(null);
    say(`Hid ${plural(groupUnlocked.length)}.${skippedNote}`);
  };
  const groupDelete = () => {
    patchMany(groupUnlocked.map((block) => block.id), (block) => ({ ...block, deleted: deletion(blockName(block, builtins)) }) as LayoutBlock);
    editor?.select(null);
    say(`Deleted ${plural(groupUnlocked.length)}. Restore them from Deleted items.${skippedNote}`);
  };
  const runGroup = (result: GroupResult<LayoutBlock>, done: string) => {
    if (!result.ok) {
      say(result.reason, true);
      return;
    }
    if (result.changed) commit({ ...doc, blocks: result.blocks });
    const skipped = result.skipped ? ` ${capitalize(lockedText(result.skipped))}.` : "";
    say(result.changed ? `${done}${skipped}` : `Already lined up.${skipped}`);
  };
  const alignReason = alignProblem(groupBlocks);
  const groupAlign = (edge: AlignEdge) => runGroup(alignFree(doc.blocks, groupIds, edge), `Aligned ${edge}.`);
  const groupActions: MiniAction[] = [
    {
      id: "align",
      label: "Align",
      name: `Align ${groupName}`,
      icon: <AlignHorizontalJustifyStart size={14} aria-hidden="true" />,
      // Snapped elements fill their cells: Align isn't offered, and says why.
      disabled: alignReason ?? undefined,
      onClick: () => editor?.showInspector("layout"),
    },
    {
      id: "lock",
      label: groupAllLocked ? "Unlock" : "Lock",
      name: `${groupAllLocked ? "Unlock" : "Lock"} ${groupName}`,
      icon: groupAllLocked ? <Unlock size={14} aria-hidden="true" /> : <Lock size={14} aria-hidden="true" />,
      pressed: groupAllLocked,
      onClick: groupLock,
    },
    // Items of different kinds only offer what they all support.
    ...(groupBlocks.every((block) => block.kind === "builtin")
      ? [{
          id: "hide",
          label: "Hide",
          name: `Hide ${groupName}`,
          icon: <EyeOff size={14} aria-hidden="true" />,
          disabled: groupHideReason,
          onClick: groupHide,
        }]
      : []),
  ];
  const groupDeleteButton = (words?: string) =>
    groupUnlocked.length ? (
      <DeleteLayoutButton name={plural(groupUnlocked.length)} onDelete={groupDelete} label={words} />
    ) : (
      <button type="button" className={words ? "layout-delete layout-delete--words" : "layout-delete"} aria-label={`Delete ${groupName}`} title="Every selected item is locked. Unlock them first." disabled>
        {words ?? "Delete"}
      </button>
    );
  const groupInspector = () => {
    const shared = sharedStyle(groupBlocks.map((block) => block.style));
    // Roles: not on text, which shows to everyone who sees the page.
    const roleBlocks = groupBlocks.filter((block): block is Exclude<LayoutBlock, { kind: "text" }> => block.kind !== "text");
    const roles = sharedValue(roleBlocks.map((block) => block.visibleTo));
    const edges: { edge: AlignEdge; label: string }[] = [
      { edge: "left", label: "Left" }, { edge: "centre", label: "Centre" }, { edge: "right", label: "Right" },
      { edge: "top", label: "Top" }, { edge: "middle", label: "Middle" }, { edge: "bottom", label: "Bottom" },
    ];
    return (
      <InspectorPortal
        name={groupName}
        tabs={{
          layout: (
            <>
              <fieldset className="layout-style-choice" title={alignReason ?? undefined}>
                <legend>Align</legend>
                {edges.map(({ edge, label }) => (
                  <button key={edge} type="button" aria-label={`Align ${label.toLowerCase()}`} disabled={Boolean(alignReason)} onClick={() => groupAlign(edge)}>
                    {label}
                  </button>
                ))}
              </fieldset>
              <fieldset className="layout-style-choice" title={alignReason ?? undefined}>
                <legend>Distribute and size</legend>
                <button type="button" disabled={Boolean(alignReason)} onClick={() => runGroup(distributeFree(doc.blocks, groupIds, "horizontal"), "Spaced evenly across.")}>
                  Distribute horizontally
                </button>
                <button type="button" disabled={Boolean(alignReason)} onClick={() => runGroup(distributeFree(doc.blocks, groupIds, "vertical"), "Spaced evenly down.")}>
                  Distribute vertically
                </button>
                <button type="button" disabled={Boolean(alignReason)} onClick={() => runGroup(matchSize(doc.blocks, groupIds, "width"), `Same width as ${blockName(groupBlocks[0], builtins)}.`)}>
                  Same width
                </button>
                <button type="button" disabled={Boolean(alignReason)} onClick={() => runGroup(matchSize(doc.blocks, groupIds, "height"), `Same height as ${blockName(groupBlocks[0], builtins)}.`)}>
                  Same height
                </button>
              </fieldset>
              <p className="muted layout-inspector-hint">
                {alignReason ?? `Lines up free elements in their cell; Same width and Same height follow ${blockName(groupBlocks[0], builtins)}, the first selected.`}
              </p>
              <InspectorCheck label="Locked" checked={groupAllLocked} onChange={() => groupLock()} hint={groupAllLocked ? undefined : groupSkipped ? "Mixed: some are locked." : undefined} />
            </>
          ),
          style: (
            <StylePanel
              kind="card"
              style={shared.style}
              mixed={shared.mixed as ReadonlySet<string>}
              onChange={(next) => {
                const replace = next === undefined || stylePresets.some((preset) => JSON.stringify(preset.style) === JSON.stringify(next));
                patchMany(groupIds, (block) => ({ ...block, style: applyStyleChange(block.style, shared.style, next, replace) }) as LayoutBlock);
              }}
            />
          ),
          visibility: (
            <VisibilityPanel
              name={groupName}
              note={roleBlocks.length < groupBlocks.length ? "Text shows to everyone who sees this page, so roles can't be set for this selection." : undefined}
              onHide={groupBlocks.every((block) => block.kind === "builtin") ? groupHide : undefined}
              hideDisabled={groupHideReason}
              onDelete={groupUnlocked.length ? groupDelete : undefined}
              extra={
                roleBlocks.length === groupBlocks.length ? (
                  <>
                    {roles.mixed && <p className="muted layout-inspector-hint layout-mixed">Mixed: the selected cards show to different roles. A change here sets the same roles for all.</p>}
                    <VisibleToChecks
                      visibleTo={roles.value}
                      onChange={(visibleTo) => patchMany(groupIds, (block) => ({ ...block, visibleTo }) as LayoutBlock)}
                    />
                  </>
                ) : null
              }
            />
          ),
        }}
      />
    );
  };

  const selected = editor?.selection?.gridKey === gridKey && editor.selection.kind === "block"
    ? doc.blocks.find((block) => editor.selection!.key === `block:${layout.pageKey}:${block.id}`)
    : undefined;

  // A block's tabs (FLOW-459): Content (the card's settings, a text's words and
  // a Note's doc settings, or why a built-in card's content is fixed), Layout,
  // Style and Visibility.
  const inspectorFor = (block: LayoutBlock) => {
    const name = blockName(block, builtins);
    const locked = Boolean(block.locked);
    const lockedReason = locked ? `${name} is locked. Unlock it first.` : undefined;
    const builtinConfig = block.kind === "builtin" ? builtinCard(layout.pageKey, block.id, block.data) : null;
    const fixed = block.kind === "builtin" && !builtinConfig ? blockFixedReason(layout.pageKey, block.id) : null;
    const record = layout.record ? { source: layout.record.source, id: layout.record.id } : null;
    const content =
      block.kind === "card" ? (
        <Suspense fallback={null}>
          <CardContent key={block.id} card={block.card} recordSource={recordSource} record={record} onChange={(card) => patch(block.id, { card })} />
        </Suspense>
      ) : builtinConfig ? (
        <Suspense fallback={null}>
          <CardContent
            key={block.id}
            card={builtinConfig}
            recordSource={recordSource}
            record={record}
            lockSource
            onReset={block.kind === "builtin" && block.data ? () => patch(block.id, { data: undefined }) : undefined}
            onChange={(card) => patch(block.id, { data: { filters: card.filters, sort: card.sort, limit: card.limit, display: card.display } })}
          />
        </Suspense>
      ) : block.kind === "text" ? (
        <>
          <label className="form-field">
            <span>Words</span>
            <textarea aria-label={`${name} words`} value={block.text} maxLength={2000} rows={3} onChange={(event) => patch(block.id, { text: event.target.value })} />
          </label>
          {/* FLOW-355: a Note is a notes doc; its text is the doc's first text. */}
          {block.variant === "note" && (
            <NoteSettings name={name} title={block.noteTitle} editRoles={block.editRoles} onChange={(change) => patch(block.id, change)} />
          )}
        </>
      ) : (
        // FLOW-392 AC3: a card whose content can't change here says why.
        <p className="muted layout-fixed-reason">{fixed ? fixedReasonText(fixed) : "This card's content is set by the page."}</p>
      );
    return (
      <InspectorPortal
        name={name}
        tabs={{
          content,
          layout: (
            <>
              <LayoutPanel
                doc={doc}
                slot={slotOf(block)}
                run={run}
                fill={block.fill !== false}
                onFill={(fill) => patch(block.id, { fill: fill ? undefined : false })}
                locked={locked}
                onLock={(on) => patch(block.id, { locked: on ? true : undefined })}
                free={Boolean(block.free)}
                onFree={(free) => run(setPlacement(doc, block.id, free, names))}
                onRestack={(direction) => run(restack(doc, block.id, direction, names))}
                phone={!block.hidePhone}
                onPhone={(shown) => patch(block.id, { hidePhone: shown ? undefined : true })}
              />
              {/* FLOW-463: can people collapse the card, and how it starts (not text). */}
              {block.kind !== "text" && <FoldSettings fold={block.fold} onChange={(fold) => patch(block.id, { fold })} />}
            </>
          ),
          style: <StylePanel kind="card" style={block.style} onChange={(style) => patch(block.id, { style })} />,
          visibility: (
            <VisibilityPanel
              name={name}
              visibleTo={block.kind === "text" ? undefined : block.visibleTo}
              onVisibleTo={block.kind === "text" ? undefined : (visibleTo) => patch(block.id, { visibleTo })}
              onHide={
                block.kind === "builtin"
                  ? () => {
                      patch(block.id, { hidden: true });
                      editor?.select(null);
                    }
                  : undefined
              }
              hideDisabled={lockedReason}
              onDelete={() => remove(block)}
              deleteDisabled={lockedReason}
              extra={
                // FLOW-469: only on a record's page.
                conditionSource && (
                  <ShowWhenEditor source={conditionSource} conditions={block.showWhen} onChange={(showWhen) => patch(block.id, { showWhen })} />
                )
              }
            />
          ),
        }}
      />
    );
  };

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
            {`Hidden items (${hiddenCount})`}
          </Button>
          {tray && (
            <div className="layout-tray-list" role="dialog" aria-label="Hidden items">
              {hiddenCount === 0 ? (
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
                  {hiddenElements.map((element) => (
                    <li key={element.key}>
                      <span>{element.name}</span>
                      <Button variant="ghost" aria-label={`Show ${element.name}`} onClick={element.show}>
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
        multiSelect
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
              <ConditionalTag source={conditionSource} conditions={block.showWhen} />
              {item.freeChrome}
              {hiddenFrom.length > 0 && (
                <span className="nav-hidden-badge layout-block-badge" title={`Hidden from: ${hiddenFrom.map(roleLabel).join(", ")}`}>
                  Hidden
                </span>
              )}
              {item.groupLead && grouped && <MiniToolbar name={groupName} actions={groupActions} extra={groupDeleteButton()} />}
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
              <div className="layout-block-body">
                <EditorOwner.Provider value={{ crumbs: [...slotCrumbs(doc, item.slot), name], selection: selectionFor(block, item.slot, slotCrumbs(doc, item.slot)) }}>
                <GridNesting.Provider value={true}>
                  {block.kind === "text" ? (
                    <textarea
                      className={`layout-text-input layout-text-input--${block.variant}`}
                      aria-label={`${variantNames[block.variant]} text`}
                      value={block.text}
                      maxLength={2000}
                      onChange={(event) => patch(block.id, { text: event.target.value })}
                    />
                  ) : block.kind === "builtin" && !content.has(block.id) && !block.data ? (
                    <p className="muted layout-absent-note">Not shown on this view.</p>
                  ) : (
                    <BlockFoldConfigContext.Provider value={block.fold ?? null}>
                      <BlockContent pageKey={layout.pageKey} block={block} content={content} record={layout.record} />
                    </BlockFoldConfigContext.Provider>
                  )}
                </GridNesting.Provider>
                </EditorOwner.Provider>
              </div>
            </div>
          );
        }}
      />
      {/* The selected card's inspector tabs, drawn in the shell's inspector frame (FLOW-455, FLOW-459). */}
      {grouped ? groupInspector() : selected && inspectorFor(selected)}
      {/* Room to scroll the last row out from under the fixed toolbar; below the frame, so it never moves it. */}
      {!nested && <div className="layout-toolbar-spacer" aria-hidden="true" />}
    </div>
  );
}
