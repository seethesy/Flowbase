import { useMemo, type ReactNode } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { fieldDef, fieldRegistry } from "../../shared/fields";
import { DELETE_COLUMN, layoutTables } from "../../shared/layout";
import { deletePermission } from "../../shared/deletions";
import { usePermissions } from "../app/permissions";
import { T } from "../app/copy";
import { DataTableRowDelete } from "./shared/row-delete";
import { useTableLayout } from "../app/live-edit/table-layout";
import { FieldValue, fieldText } from "./layout-fields";

// A layout-aware table's columns (FLOW-254), loaded only when the page has a
// saved column set or is in edit mode, so the field registry and the Columns
// editor stay out of the first load. The code's columns as they are until a
// column set is saved for the table; then the saved set in its order, the
// code's own cell for a column it has and a registry cell for one it doesn't,
// sorting only where the field is sortable.

const columnKey = <Row,>(column: ColumnDef<Row, unknown>) =>
  column.id ?? (column as { accessorKey?: string }).accessorKey ?? "";

const pickerName = (key: string) => key.charAt(0).toUpperCase() + key.slice(1);

export default function LayoutColumns<Row>({
  copyKey,
  columns,
  children,
}: {
  copyKey: string;
  columns: ColumnDef<Row, unknown>[];
  children: (
    columns: ColumnDef<Row, unknown>[],
    editor: ReactNode,
    resize?: (key: string, width: number) => void,
    // FLOW-460: the saved rows per page default and the header row hidden.
    options?: { pageSize?: number; headerHidden: boolean },
  ) => ReactNode;
}) {
  const target = layoutTables[copyKey];
  const codeColumns = columns.map((column) => ({
    key: columnKey(column),
    // A control column with no header text (a task's Done check) is named by its key.
    header: typeof column.header === "string" && column.header ? column.header : pickerName(columnKey(column)),
    hidden: Boolean(column.meta?.defaultHidden),
  }));
  const layout = useTableLayout(copyKey, codeColumns, true);
  // FLOW-425 AC3: no Delete column for a viewer who can't delete these records.
  const { can } = usePermissions();
  const canDelete = target?.deletable ? can(deletePermission[target.deletable]) : false;
  const configKey = JSON.stringify(layout.custom ? layout.columns : null);
  const shown = useMemo(() => {
    // Columns left out by default (FLOW-404) stay out until a column set is saved.
    if (!target || !layout.custom) return columns.filter((column) => !column.meta?.defaultHidden);
    const source = target.source;
    // A sourceless table whose code columns can be picked (FLOW-404): the saved
    // set, in its order, with its widths.
    if (!source && target.codePicker)
      return layout.columns.flatMap((config) => {
        const existing = columns.find((column) => columnKey(column) === config.key);
        return existing ? [{ ...existing, meta: { ...existing.meta, width: config.width } }] : [];
      });
    // A table with no source (FLOW-296) keeps its code's columns in their order;
    // only the saved widths apply.
    if (!source)
      return columns.map((column) => {
        const width = layout.columns.find((config) => config.key === columnKey(column))?.width;
        return width ? { ...column, meta: { ...column.meta, width } } : column;
      });
    return layout.columns.flatMap((config): ColumnDef<Row, unknown>[] => {
      // FLOW-425: a trash button per row; never sorted, exported or opening the row.
      if (config.key === DELETE_COLUMN) {
        if (!canDelete) return [];
        const titleField = fieldRegistry[source].titleField;
        return [
          {
            id: DELETE_COLUMN,
            header: () => <T id="shared.data-table.column.delete">Delete</T>,
            enableSorting: false,
            cell: ({ row }) => (
              <DataTableRowDelete row={row.original} name={String((row.original as Record<string, unknown>)[titleField] ?? "")} />
            ),
            meta: { width: config.width, exportable: false, opensRecord: true },
          },
        ];
      }
      const def = fieldDef(source, config.key);
      const existing = columns.find((column) => columnKey(column) === config.key);
      const meta = { ...existing?.meta, width: config.width };
      if (existing) return [{ ...existing, meta, ...(def ? { enableSorting: Boolean(def.sortable) } : {}) }];
      if (!def) return [];
      return [
        {
          id: def.key,
          header: def.label,
          accessorFn: (row) => fieldText(source, def.key, row as Record<string, unknown>),
          cell: ({ row }) => <FieldValue source={source} field={def.key} row={row.original as Record<string, unknown>} />,
          enableSorting: Boolean(def.sortable),
          meta,
        },
      ];
    });
    // configKey stands for layout.columns.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columns, configKey, target, canDelete]);
  const sized = shown.map((column) => {
    const width = layout.personalWidths[columnKey(column)];
    return width ? { ...column, meta: { ...column.meta, width } } : column;
  });
  return layout.deleted || layout.hidden ? null : <>{layout.wrap(children(sized, layout.editor, layout.resize, { pageSize: layout.pageSize, headerHidden: layout.headerHidden }))}</>;
}
