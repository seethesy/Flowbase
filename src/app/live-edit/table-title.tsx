import { createContext, useContext, useId, type ReactNode } from "react";
import { layoutTables, type TableConfig } from "../../../shared/layout";
import { useCardTitle } from "./card-title-context";
import { repeatsTitle, usePageTitleText } from "./page-title";

// FLOW-698: a built-in table's header bar, its name above the table. Kept out
// of table-layout.tsx so a table with no saved layout draws it without
// loading the field registry or the Columns editor.

// FLOW-702: the Search box of the DataTable drawn inside, on the bar's right;
// null when the table shows none.
export const TableSearchContext = createContext<ReactNode>(null);

// The bar's default name: the table's own (its page's list name), else "Table".
export const defaultTableTitle = (tableKey: string) => layoutTables[tableKey]?.title ?? "Table";

// The bar for one table: its saved name, else `title` (a name the code knows),
// else a card heading around it, else the default. It shows unless hidden, and
// starts hidden in a card whose heading already names the table, or when the
// page title already says its name (FLOW-731).
export function useTableTitle(tableKey: string, config: TableConfig | undefined, title?: string) {
  const cardTitle = useCardTitle();
  const id = useId();
  const known = Boolean(layoutTables[tableKey]);
  const fallback = title ?? (cardTitle || defaultTableTitle(tableKey));
  const name = config?.title?.trim() || fallback;
  const pageTitle = usePageTitleText();
  const shownByDefault = cardTitle === null && !repeatsTitle(name, pageTitle);
  const shown = known && (config?.titleHidden === undefined ? shownByDefault : !config.titleHidden);
  const search = useContext(TableSearchContext);
  // With the name hidden (or no name), a Search box still gets a bar of its own.
  const searchBar = (node: ReactNode) => search
    ? <><div className="layout-table-bar layout-table-bar--search">{search}</div>{node}</>
    : node;
  // The bar names the table (a group labelled by it) rather than adding a
  // page heading, so the page's own headings stay the page's outline.
  const titled = (node: ReactNode): ReactNode =>
    known && shown ? (
      <div className="layout-table-titled" role="group" aria-labelledby={id}>
        <div className="layout-table-bar">
          <span className="layout-table-title" id={id}>{name}</span>
          {search}
        </div>
        {node}
      </div>
    ) : known && cardTitle === null ? (
      // Hidden, the name still labels the table for a screen reader.
      <div className="layout-table-titled" role="group" aria-label={name}>{searchBar(node)}</div>
    ) : search ? <div className="layout-table-titled">{searchBar(node)}</div> : node;
  return { name, fallback, shown, shownByDefault, titled };
}

// The bar around a table rendered without its layout chrome.
export function TableTitled({ tableKey, config, children }: { tableKey: string; config: TableConfig | undefined; children: ReactNode }) {
  return <>{useTableTitle(tableKey, config).titled(children)}</>;
}
