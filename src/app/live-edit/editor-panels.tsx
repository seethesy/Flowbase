import { useEffect, useState, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import { Eye, EyeOff, Lock, Search, Unlock } from "lucide-react";
import { Button } from "../../components/ui/button";
import { Dropdown } from "../../components/ui/Dropdown";
import { formatBusinessDateTime } from "../../../shared/time";
import { DeleteLayoutButton } from "./layout-deletion";
import { addName } from "./text-variants";
import { ADD_MIME, useEditor, type AddWhat, type PageTools, type TreeNode } from "./editor-context";

// The rail's Add, Structure and Deleted panels (FLOW-465, FLOW-466), working
// through the page grid editor's PageTools. Loaded with the editor shell, only
// when an Admin edits. Edit chrome: its wording isn't wrapped in <T>.

// The page's own grid's tools; nested page grids (a card holding a page of its
// own) come after it.
function usePages(): PageTools[] {
  const editor = useEditor();
  const pages = (editor?.grids ?? []).flatMap((grid) => (grid.page ? [grid.page] : []));
  return [...pages.filter((page) => page.main), ...pages.filter((page) => !page.main)];
}

// ---- Add (FLOW-465) ---------------------------------------------------------------

type Tile = { what: AddWhat; group: "Cards" | "Tables" | "Content"; hint: string };
const tiles: Tile[] = [
  { what: { kind: "card" }, group: "Cards", hint: "Rows from a list you choose in its Content tab" },
  { what: { kind: "card", preset: "Standard" }, group: "Cards", hint: "A card with a border" },
  { what: { kind: "card", preset: "Elevated" }, group: "Cards", hint: "A card with a shadow" },
  { what: { kind: "card", preset: "Minimal" }, group: "Cards", hint: "A light, compact card" },
  { what: { kind: "fields" }, group: "Cards", hint: "One record's fields as boxes" },
  { what: { kind: "table" }, group: "Tables", hint: "A table of rows, columns set in its Content tab" },
  { what: { kind: "text", variant: "text" }, group: "Content", hint: "A paragraph of words" },
  { what: { kind: "text", variant: "heading" }, group: "Content", hint: "A heading line" },
  { what: { kind: "text", variant: "note" }, group: "Content", hint: "A notes doc people can edit" },
  { what: { kind: "text", variant: "divider" }, group: "Content", hint: "A line across its cell" },
];
const addTabs = ["All", "Cards", "Tables", "Content"] as const;

export function AddPanel() {
  const pages = usePages();
  const [to, setTo] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<(typeof addTabs)[number]>("All");
  const page = pages.find((each) => each.pageKey === to) ?? pages[0];
  if (!page) return <p className="muted">This page has no grid to add to.</p>;
  const words = query.trim().toLowerCase();
  const shown = tiles.filter(
    (tile) => (tab === "All" || tile.group === tab) && (!words || `${addName(tile.what)} ${tile.hint}`.toLowerCase().includes(words)),
  );
  return (
    <div className="editor-add-panel">
      <label className="editor-search">
        <Search size={14} aria-hidden="true" />
        <input type="search" aria-label="Search elements" placeholder="Search elements" value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
      {pages.length > 1 && (
        <label className="form-field">
          <span>Add to</span>
          <Dropdown aria-label="Add to" value={page.pageKey} onChange={(event) => setTo(event.target.value)}>
            {pages.map((each) => (
              <option key={each.pageKey} value={each.pageKey}>
                {each.label}
              </option>
            ))}
          </Dropdown>
        </label>
      )}
      <div className="editor-tabs" role="tablist" aria-label="Element kinds">
        {addTabs.map((name) => (
          <button key={name} type="button" role="tab" aria-selected={tab === name} onClick={() => setTab(name)}>
            {name}
          </button>
        ))}
      </div>
      <p className="muted editor-hint">
        {page.placing ? "Pick an empty cell on the page, or New row at bottom in the bar below." : "Drag onto an empty cell or between rows, or click and then pick a cell."}
      </p>
      {shown.length === 0 ? (
        <p className="muted">Nothing matches.</p>
      ) : (
        <ul className="editor-tiles" role="list">
          {shown.map((tile) => {
            const name = addName(tile.what);
            const why = page.refusal(tile.what);
            const id = `add-why-${name.replace(/\W+/g, "-").toLowerCase()}`;
            return (
              <li key={name}>
                <button
                  type="button"
                  className="editor-tile"
                  aria-label={name}
                  draggable={!why}
                  aria-disabled={why ? true : undefined}
                  aria-describedby={why ? id : undefined}
                  title={why ?? tile.hint}
                  onDragStart={(event) => {
                    event.dataTransfer.setData(ADD_MIME, JSON.stringify(tile.what));
                    event.dataTransfer.effectAllowed = "copy";
                  }}
                  onClick={() => (why ? undefined : page.startAdd(tile.what))}
                >
                  <strong>{name}</strong>
                  <small>{tile.hint}</small>
                </button>
                {why && (
                  <small id={id} className="editor-tile-why">
                    {why}
                  </small>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="muted editor-hint">Buttons and filters belong to their page or table: select one on the page to change it.</p>
    </div>
  );
}

// ---- Structure (FLOW-465) -----------------------------------------------------------

// The elements drawn inside a block (its headings, buttons, filter bars,
// tables and card boxes), from the page itself: each selects like a press.
type DomNode = { key: string; label: string; kind: string; element: HTMLElement };
const kindNames: Record<string, string> = { heading: "Heading", text: "Text", button: "Button", filters: "Filter bar", table: "Table" };
function domNodes(scope: Element | null, own: (element: HTMLElement) => boolean): DomNode[] {
  if (!scope) return [];
  return [...scope.querySelectorAll<HTMLElement>("[data-selectable], .layout-card-box-frame[aria-label]")]
    .filter(own)
    .map((element) => ({
      key: element.dataset.selectable ?? `box:${element.dataset.itemId ?? element.getAttribute("aria-label")}`,
      label: (element.getAttribute("aria-label") ?? "").split(",")[0],
      kind: element.dataset.selectableKind ? (kindNames[element.dataset.selectableKind] ?? "Element") : "Box",
      element,
    }));
}
const pressSelect = (element: HTMLElement) => {
  element.scrollIntoView({ block: "nearest" });
  element.focus();
  element.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
};
const TREE_MIME = "application/x-flowbase-tree";

export function StructurePanel() {
  const pages = usePages();
  const editor = useEditor();
  const [several, setSeveral] = useState<string[]>([]);
  // The page's own DOM is read after it draws.
  const [, redraw] = useState(0);
  useEffect(() => {
    const id = window.setTimeout(() => redraw((n) => n + 1), 0);
    return () => window.clearTimeout(id);
  }, [editor?.selection, pages.length]);
  if (!pages.length) return <p className="muted">This page has no grid.</p>;
  const selectedKey = editor?.selection?.key;
  // FLOW-467: the elements selected together on the canvas.
  const together = (editor?.group ?? []).map((each) => each.key);
  const header = domNodes(document.querySelector(".page-heading"), () => true);
  const pick = (key: string, shift: boolean, act: () => void) => {
    if (shift) {
      setSeveral((current) => (current.includes(key) ? current.filter((k) => k !== key) : [...current, key]));
      return;
    }
    setSeveral([]);
    act();
  };
  const leaf = (node: DomNode) => (
    <li key={node.key} role="treeitem" aria-selected={selectedKey === node.key || several.includes(node.key)}>
      <button type="button" className="editor-tree-item" aria-label={`${node.label}, ${node.kind.toLowerCase()}`} title={node.kind} onClick={(event) => pick(node.key, event.shiftKey, () => pressSelect(node.element))}>
        <span>{node.label}</span>
        <small>{node.kind}</small>
      </button>
    </li>
  );
  return (
    <div className="editor-structure-panel">
      <p className="muted editor-hint">Click to select; Shift and click adds to the selection. Drag an element onto another (or Alt+Arrow keys) to move it.</p>
      {header.length > 0 && (
        <section aria-label="Page header">
          <h4>Page header</h4>
          <ul role="tree" aria-label="Page header">{header.map(leaf)}</ul>
        </section>
      )}
      {pages.map((page) => (
        <section key={page.pageKey} aria-label={page.main ? "Page" : page.label}>
          {!page.main && <h4>{page.label}</h4>}
          <ul role="tree" aria-label={page.main ? "Page structure" : `${page.label} structure`}>
            {page.tree.map((row) => (
              <TreeBranch key={row.key} page={page} node={row} selectedKey={selectedKey} several={[...several, ...together]} pick={pick} leaf={leaf} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function TreeBranch({
  page,
  node,
  selectedKey,
  several,
  pick,
  leaf,
}: {
  page: PageTools;
  node: TreeNode;
  selectedKey: string | undefined;
  several: string[];
  pick: (key: string, shift: boolean, act: () => void) => void;
  leaf: (node: DomNode) => ReactNode;
}) {
  const [over, setOver] = useState(false);
  const block = node.blockId;
  const drop = {
    onDragOver: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes(TREE_MIME) || (!block && !node.slot)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      setOver(true);
    },
    onDragLeave: () => setOver(false),
    onDrop: (event: DragEvent) => {
      setOver(false);
      const id = event.dataTransfer.getData(TREE_MIME);
      if (!id || id === block) return;
      event.preventDefault();
      page.moveTo(id, block ? { blockId: block } : { slot: node.slot! });
    },
  };
  if (block) {
    const frame = document.querySelector(`[data-grid-key="page:${CSS.escape(page.pageKey)}"][data-block-id="${CSS.escape(block)}"]`);
    const body = frame?.querySelector(":scope > .layout-block-body") ?? null;
    // Only this block's own elements, not those of a page grid nested in it.
    const inner = domNodes(body, (element) => element.closest("[data-block-id]") === frame);
    const key = `block:${page.pageKey}:${block}`;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
      event.preventDefault();
      page.moveBy(block, event.key === "ArrowUp" ? -1 : 1);
    };
    return (
      <li role="treeitem" aria-selected={selectedKey === key || several.includes(key)} aria-expanded={inner.length ? true : undefined} className={over ? "is-drop-target" : undefined} {...drop}>
        <div className="editor-tree-row">
          <button
            type="button"
            className="editor-tree-item"
            aria-label={node.label}
            title={`${node.kind}. Alt+Arrow keys move it.`}
            draggable={!node.locked}
            onDragStart={(event) => {
              event.dataTransfer.setData(TREE_MIME, block);
              event.dataTransfer.effectAllowed = "move";
            }}
            onKeyDown={onKeyDown}
            onClick={(event) => (event.shiftKey ? page.toggleBlock(block) : pick(key, false, () => page.selectBlock(block)))}
          >
            <span>{node.label}</span>
            <small>{node.kind}</small>
          </button>
          <span className="editor-tree-tools">
            {node.canHide && (
              <button type="button" aria-label={`Hide ${node.label}`} title={`Hide ${node.label}`} onClick={() => page.setHidden(block)}>
                <EyeOff size={14} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              aria-label={`${node.locked ? "Unlock" : "Lock"} ${node.label}`}
              aria-pressed={Boolean(node.locked)}
              title={node.locked ? "Unlock" : "Lock"}
              onClick={() => page.setLocked(block, !node.locked)}
            >
              {node.locked ? <Lock size={14} aria-hidden="true" /> : <Unlock size={14} aria-hidden="true" />}
            </button>
          </span>
        </div>
        {inner.length > 0 && <ul role="group">{inner.map(leaf)}</ul>}
      </li>
    );
  }
  return (
    <li role="treeitem" aria-expanded={node.children.length ? true : undefined} className={`editor-tree-branch${over ? " is-drop-target" : ""}`} {...(node.slot ? drop : {})}>
      <span className="editor-tree-label">
        {node.label}
        {node.slot && !node.children.length && <small> (empty)</small>}
      </span>
      {node.children.length > 0 && (
        <ul role="group">
          {node.children.map((child) => (
            <TreeBranch key={child.key} page={page} node={child} selectedKey={selectedKey} several={several} pick={pick} leaf={leaf} />
          ))}
        </ul>
      )}
    </li>
  );
}

// ---- Deleted (FLOW-466) -----------------------------------------------------------------

export function DeletedPanel() {
  const pages = usePages();
  const [resetting, setResetting] = useState<string | null>(null);
  if (!pages.length) return <p className="muted">This page has no layout to restore.</p>;
  return (
    <div className="editor-deleted-panel">
      {pages.map((page) => (
        <section key={page.pageKey} aria-label={page.main ? "This page" : page.label}>
          {!page.main && <h4>{page.label}</h4>}
          <h5>{`Hidden (${page.hidden.length})`}</h5>
          {page.hidden.length === 0 ? (
            <p className="muted">Nothing is hidden.</p>
          ) : (
            <ul className="editor-deleted-list" aria-label={`Hidden on ${page.label.toLowerCase()}`}>
              {page.hidden.map((entry) => (
                <li key={entry.key}>
                  <span>
                    {entry.name}
                    <small>{entry.kind}</small>
                  </span>
                  <Button variant="ghost" aria-label={`Show ${entry.name}`} onClick={entry.show}>
                    <Eye size={14} aria-hidden="true" /> Show
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <h5>{`Deleted (${page.deleted.length})`}</h5>
          {page.deleted.length === 0 ? (
            <p className="muted">Nothing is deleted.</p>
          ) : (
            <ul className="editor-deleted-list" aria-label={`Deleted on ${page.label.toLowerCase()}`}>
              {page.deleted.map((entry) => (
                <li key={entry.key}>
                  <span>
                    {entry.name}
                    <small>{entry.by ? `${entry.kind} · Deleted by ${entry.by}, ${formatBusinessDateTime(entry.at)}` : `${entry.kind} · Hidden title bar`}</small>
                  </span>
                  <Button variant="ghost" aria-label={`Restore ${entry.name}`} onClick={entry.restore}>
                    Restore
                  </Button>
                  {entry.forever && <DeleteLayoutButton name={entry.name} permanent onDelete={entry.forever} />}
                </li>
              ))}
            </ul>
          )}
          {resetting === page.pageKey ? (
            <span className="layout-confirm" role="alertdialog" aria-label="Reset page layout?">
              <span>Reset this page to its default layout? Custom cards, text and colors go too. Permanently removed built-in items return.</span>
              <Button
                variant="destructive"
                onClick={() => {
                  page.reset();
                  setResetting(null);
                }}
              >
                Reset
              </Button>
              <Button variant="ghost" onClick={() => setResetting(null)}>
                Keep
              </Button>
            </span>
          ) : (
            <Button variant="outline" className="editor-reset" disabled={!page.canReset} onClick={() => setResetting(page.pageKey)}>
              {page.main ? "Reset this page to the original…" : `Reset ${page.label} to the original…`}
            </Button>
          )}
        </section>
      ))}
    </div>
  );
}
