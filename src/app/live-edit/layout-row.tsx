import { Children, Fragment, isValidElement, lazy, Suspense, type ReactElement, type ReactNode } from "react";
import { T } from "../copy";
import { layoutItemGone, type LayoutRow as SavedRow } from "../../../shared/layout";
import { usePageLayoutContext, type PageLayout } from "./layout-context";
import { styleClass, styleVars } from "./layout-style-view";

// Buttons, toggles and filters in a row as layout items (FLOW-432): a page's
// action row, a card heading's actions, a filter bar, a calendar toolbar. In
// live edit the Admin moves each one left or right within its row (Q1 A1: not
// out of it), restyles it, or deletes it to Deleted items. Deleting hides the
// control only: permissions and the action itself are unchanged.
//
// An item's id is its <LayoutItem id>, else the first wording key (<T id> or a
// copyId) inside it, so the ids follow the wording key rules (FLOW-277). A
// child with neither stays where the code puts it and can't be moved; the
// guard test (tests/settings/layout-row-coverage.test.ts) keeps new ones out.

export function LayoutItem({ children }: { id: string; name?: string; children: ReactNode }) {
  return <>{children}</>;
}

type Item = { id: string; name: string };
// Props searched after the children (scripts/layout-row-coverage.mjs reads the same).
const LABEL_PROPS = ["label", "placeholder", "summary", "title"];
const textOf = (node: ReactNode): string =>
  typeof node === "string" || typeof node === "number" ? String(node)
  : Array.isArray(node) ? node.map(textOf).join("")
  : isValidElement<{ children?: ReactNode }>(node) ? textOf(node.props.children) : "";

// The id and name of a row's child, or null when it has none.
export function rowItemOf(node: ReactNode, depth = 0): Item | null {
  if (depth > 8 || !isValidElement(node)) {
    if (Array.isArray(node) && depth <= 8) for (const each of node) { const found = rowItemOf(each, depth + 1); if (found) return found; }
    return null;
  }
  const element = node as ReactElement<{ id?: unknown; name?: unknown; copyId?: unknown; children?: ReactNode }>;
  const { props } = element;
  if (element.type === LayoutItem && typeof props.id === "string")
    return { id: props.id, name: typeof props.name === "string" ? props.name : textOf(props.children) || props.id };
  if (element.type === T && typeof props.id === "string") return { id: props.id, name: textOf(props.children) || props.id };
  if (typeof props.copyId === "string") return { id: props.copyId, name: props.copyId };
  const children = Children.toArray(props.children);
  for (const child of children) {
    const found = rowItemOf(child, depth + 1);
    if (found) return found;
  }
  // A label, placeholder, summary or title given as JSX (a FormField's label).
  for (const name of LABEL_PROPS) {
    const found = rowItemOf((props as Record<string, ReactNode>)[name], depth + 1);
    if (found) return found;
  }
  return null;
}

// The ids in force: the saved order for ids still in the code, then the rest
// in code order.
export function arrangedRow(saved: string[] | undefined, ids: string[]): string[] {
  const kept = (saved ?? []).filter((id) => ids.includes(id));
  return [...kept, ...ids.filter((id) => !kept.includes(id))];
}

const flatten = (children: ReactNode): ReactNode[] =>
  Children.toArray(children).flatMap((child) =>
    isValidElement<{ children?: ReactNode }>(child) && child.type === Fragment ? flatten(child.props.children) : [child]);

const RowItemChrome = lazy(() => import("./layout-row-editor"));

// `layout`: the page's, when the row sits outside its PageGrid (a PageHeader);
// else the surrounding grid's.
export function LayoutRow({ rowKey, layout: given, children }: { rowKey: string; layout?: PageLayout | null; children: ReactNode }) {
  const context = usePageLayoutContext();
  const layout = given === undefined ? context : given;
  if (!layout) return <>{children}</>;
  const row: SavedRow | undefined = layout.doc?.rows?.[rowKey];
  if (!row && !layout.editing) return <>{children}</>;
  // A fragment's children are items of their own (a heading's two buttons).
  const all = flatten(children);
  const seen = new Set<string>();
  const entries = all.map((child) => {
    const item = rowItemOf(child);
    // A repeated id is left where it is.
    if (!item || seen.has(item.id) || !/^[a-z0-9]+(?:[-_.][a-z0-9]+)*$/.test(item.id)) return { child, item: null };
    seen.add(item.id);
    return { child, item };
  });
  const byId = new Map(entries.flatMap((entry) => (entry.item ? [[entry.item.id, entry] as const] : [])));
  const order = arrangedRow(row?.order, [...byId.keys()]);
  let next = 0;
  const placed = entries.map((entry) => (entry.item ? byId.get(order[next++])! : entry));
  const live = order.filter((id) => !layoutItemGone(row?.items?.[id] ?? {}));
  return (
    <>
      {placed.map(({ child, item }, index) => {
        if (!item) return <Fragment key={`code-${index}`}>{child}</Fragment>;
        const state = row?.items?.[item.id];
        if (state && layoutItemGone(state)) return null;
        const look = state?.style;
        if (layout.editing)
          return (
            <span key={item.id} className={`layout-row-item is-editing ${styleClass(look)}`} style={styleVars(look)} data-row-item={item.id}>
              {child}
              <Suspense fallback={null}>
                <RowItemChrome layout={layout} rowKey={rowKey} item={item} order={order} live={live} />
              </Suspense>
            </span>
          );
        if (!look) return <Fragment key={item.id}>{child}</Fragment>;
        return (
          <span key={item.id} className={`layout-row-item ${styleClass(look)}`} style={styleVars(look)} data-row-item={item.id}>
            {child}
          </span>
        );
      })}
    </>
  );
}
