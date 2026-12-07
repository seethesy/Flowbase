import { useId, type ReactNode } from "react";
import { layoutTables, type TableConfig } from "../../../shared/layout";
import { useCardTitle } from "./card-title-context";

// FLOW-698: a built-in table's header bar, its name above the table. Kept out
// of table-layout.tsx so a table with no saved layout draws it without
// loading the field registry or the Columns editor.

// The bar's default name: the table's own (its page's list name), else "Table".
export const defaultTableTitle = (tableKey: string) => layoutTables[tableKey]?.title ?? "Table";

// The bar for one table: its saved name, else `title` (a name the code knows),
// else a card heading around it, else the default. It shows unless hidden, and
// starts hidden in a card whose heading already names the table.
export function useTableTitle(tableKey: string, config: TableConfig | undefined, title?: string) {
  const cardTitle = useCardTitle();
  const id = useId();
  const known = Boolean(layoutTables[tableKey]);
  const fallback = title ?? (cardTitle || defaultTableTitle(tableKey));
  const name = config?.title?.trim() || fallback;
  const shownByDefault = cardTitle === null;
  const shown = known && (config?.titleHidden === undefined ? shownByDefault : !config.titleHidden);
  // The bar names the table (a group labelled by it) rather than adding a
  // page heading, so the page's own headings stay the page's outline.
  const titled = (node: ReactNode): ReactNode =>
    !known ? node : shown ? (
      <div className="layout-table-titled" role="group" aria-labelledby={id}>
        <div className="layout-table-header">
          <span className="layout-table-title" id={id}>{name}</span>
        </div>
        {node}
      </div>
    ) : shownByDefault ? (
      // Hidden, the name still labels the table for a screen reader.
      <div className="layout-table-titled" role="group" aria-label={name}>{node}</div>
    ) : node;
  return { name, fallback, shown, shownByDefault, titled };
}

// The bar around a table rendered without its layout chrome.
export function TableTitled({ tableKey, config, children }: { tableKey: string; config: TableConfig | undefined; children: ReactNode }) {
  return <>{useTableTitle(tableKey, config).titled(children)}</>;
}
