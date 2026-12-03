import { lazy, type ReactNode } from "react";
import { canReadField, fieldRegistry } from "../../../shared/fields";
import { controlColumns, DELETE_COLUMN, layoutItemGone, layoutTables, type ColumnConfig, type TableConfig } from "../../../shared/layout";
import { usePageLayoutContext } from "./layout-state";
import { usePermissions } from "../permissions";
import { useTableWidths, clampColumnWidth } from "../../components/shared/table-widths";
import { Selectable } from "./selectable";

const TableChrome = lazy(() => import("./element-chrome").then((module) => ({ default: module.TableChrome })));

// A table's columns (FLOW-254): the saved column set of the surrounding page's
// layout, or the code's own columns when none is saved. A viewer never gets a
// registry column whose field they can't read; code-only columns keep their own
// rules. In live edit the table is selected like a block (FLOW-480): its mini
// toolbar has Edit, Hide and Delete, and the inspector (FLOW-460) its columns,
// filters and rows per page in one place.

// hidden: left out until an Admin adds it in Columns (FLOW-404).
export type CodeColumn = { key: string; header: string; hidden?: boolean };

// A table's name in the editor: "Events table", or "Table" with no source.
export const tableName = (tableKey: string) => {
  const source = layoutTables[tableKey]?.source;
  return source ? `${fieldRegistry[source].label} table` : "Table";
};

// `paged`: a DataTable, whose pager takes the rows per page default (FLOW-460).
export function useTableLayout(tableKey: string, codeColumns: CodeColumn[], paged = false) {
  const layout = usePageLayoutContext();
  const { actor } = usePermissions();
  const personal = useTableWidths(tableKey);
  const target = layoutTables[tableKey];
  const config: TableConfig | undefined = target ? layout?.doc?.tables[tableKey] : undefined;
  const saved = config?.columns;
  // A table with no source (FLOW-296) shows only its code's own columns.
  const readable = (key: string) =>
    !target ||
    !target.source ||
    controlColumns.has(key) ||
    // FLOW-425: the Delete column, on a table whose rows can be deleted.
    (key === DELETE_COLUMN && Boolean(target.deletable)) ||
    target.code.includes(key) ||
    (actor !== null && canReadField(actor, target.source, key));
  const columns: ColumnConfig[] = (saved ?? codeColumns.filter((column) => !column.hidden).map((column) => ({ key: column.key }))).filter((column) =>
    readable(column.key),
  );
  // Changes the table's saved settings; the first change saves its columns as
  // they show now, so a rows-per-page or header change keeps them.
  const change = (values: Partial<TableConfig>) =>
    layout?.update((doc) => ({ ...doc, tables: { ...doc.tables, [tableKey]: { ...(doc.tables[tableKey] ?? { columns }), ...values } } }));
  const setColumns = (next: ColumnConfig[]) => change({ columns: next });
  // Column width drag in edit mode (FLOW-273): sets one column's width, saving
  // the table's column set the first time.
  // A table with no source (FLOW-296) may show a code column its saved set
  // doesn't list yet; resizing it adds it.
  const resizeColumn = (key: string, width: number) => {
    const clamped = clampColumnWidth(width);
    setColumns(
      columns.some((column) => column.key === key)
        ? columns.map((column) => (column.key === key ? { ...column, width: clamped } : column))
        : [...columns, { key, width: clamped }],
    );
  };
  const resetColumns = () =>
    layout?.update((doc) => {
      const tables = { ...doc.tables };
      delete tables[tableKey];
      return { ...doc, tables };
    });
  const editing = Boolean(target && layout?.editing);
  const name = tableName(tableKey);
  const selectionKey = `table:${layout?.pageKey ?? "page"}:${tableKey}`;
  return {
    // Whether a column set is saved or staged; without one the table renders
    // exactly as its code does.
    deleted: Boolean(config && layoutItemGone(config)),
    // FLOW-480: hidden from the page; Hidden items brings it back.
    hidden: Boolean(config?.hidden),
    custom: saved !== undefined,
    columns,
    // FLOW-460: the rows per page a person starts with, and the header row hidden.
    pageSize: config?.pageSize,
    headerHidden: Boolean(config?.headerHidden),
    personalWidths: layout?.editing ? {} : personal.widths,
    editable: editing,
    // Only in edit mode, where a header's drag handle calls it.
    resize: target ? (layout?.editing ? resizeColumn : personal.resize) : undefined,
    // In edit mode, the table's tag in its toolbar: a press there selects it.
    editor: editing ? <span className="layout-select-tag" aria-hidden="true">{name}</span> : null,
    // In edit mode, the table as a selectable element with its chrome.
    wrap: (node: ReactNode) =>
      editing && layout ? (
        <Selectable
          as="div"
          kind="table"
          selectionKey={selectionKey}
          label={name}
          press="background"
          className="layout-table-selectable"
          data={{ "data-layout-table": tableKey }}
          chrome={
            <TableChrome
              layout={layout}
              tableKey={tableKey}
              name={name}
              columns={columns}
              codeColumns={codeColumns}
              custom={saved !== undefined}
              config={config}
              paged={paged}
              onColumns={setColumns}
              onChange={change}
              onReset={resetColumns}
            />
          }
        >
          {node}
        </Selectable>
      ) : (
        node
      ),
  };
}

// The hook as a component, for a page that renders its table inline.
export function TableLayout({
  tableKey,
  codeColumns,
  paged = false,
  children,
}: {
  tableKey: string;
  codeColumns: CodeColumn[];
  // A table with its own pager that reads the rows per page default (FLOW-481).
  paged?: boolean;
  children: (layout: ReturnType<typeof useTableLayout>) => ReactNode;
}) {
  const layout = useTableLayout(tableKey, codeColumns, paged);
  return layout.deleted || layout.hidden ? null : <>{layout.wrap(children(layout))}</>;
}
