import { controlColumns, DELETE_COLUMN, layoutTables, type ColumnConfig } from "../../../shared/layout";
import { fieldRegistry, readableFields } from "../../../shared/fields";
import { Button } from "../../components/ui/button";
import { Dropdown } from "../../components/ui/Dropdown";
import { ColumnPicker } from "./column-picker";
import { usePermissions } from "../permissions";
import type { CodeColumn } from "./table-layout";

// A table's Columns section in its inspector (FLOW-460; the Columns popover
// of FLOW-254 is gone): show or hide each column, drag it into place, locked
// columns marked, "+ Add column", the Delete column (FLOW-425) and Reset
// columns. Widths are still dragged in the table's header. Edit chrome, not
// wrapped in <T>.
export function ColumnsSection({
  tableKey,
  columns,
  codeColumns,
  custom,
  onChange,
  onReset,
}: {
  tableKey: string;
  columns: ColumnConfig[];
  codeColumns: CodeColumn[];
  custom: boolean;
  onChange: (columns: ColumnConfig[]) => void;
  onReset: () => void;
}) {
  const { actor } = usePermissions();
  const target = layoutTables[tableKey];
  const reset = (
    <Button variant="ghost" disabled={!custom} onClick={onReset}>
      Reset columns
    </Button>
  );
  // A table with no source has no fields to pick (FLOW-296): only its column
  // widths change, and Reset clears them. One with codePicker (FLOW-404) picks
  // among its code columns.
  if (!target.source && !target.codePicker)
    return (
      <div className="layout-columns-editor">
        <p className="muted">This table's columns are set by the page; drag a column's edge in its header to change its width.</p>
        {reset}
      </div>
    );
  const source = target.source;
  // Code-only and control columns are named by their header; every column of
  // a sourceless table is a code column.
  const controls: Record<string, string> = Object.fromEntries(
    codeColumns
      .filter((column) => !source || controlColumns.has(column.key) || target.code.includes(column.key))
      .map((column) => [column.key, column.header]),
  );
  // FLOW-425: a trash button per row, on a table whose records can be deleted.
  if (target.deletable) controls[DELETE_COLUMN] = "Delete";
  const extra = [
    ...codeColumns.filter((column) => controls[column.key] && !target.locked.includes(column.key)).map((column) => column.key),
    ...(target.deletable ? [DELETE_COLUMN] : []),
  ];
  const shown = new Set(columns.map((column) => column.key));
  // "+ Add column": every column that can show and doesn't yet.
  const addable = [
    ...(source && actor ? readableFields(actor, source).filter((field) => !target.hiddenFields?.includes(field.key)).map((field) => ({ key: field.key, label: field.label })) : []),
    ...extra.filter((key) => !source || !fieldRegistry[source].fields.some((field) => field.key === key)).map((key) => ({ key, label: controls[key] ?? key })),
  ].filter((column, index, all) => !shown.has(column.key) && all.findIndex((other) => other.key === column.key) === index);
  return (
    <div className="layout-columns-editor">
      <ColumnPicker source={source} columns={columns} locked={target.locked} controls={controls} onChange={onChange} extra={extra} hidden={target.hiddenFields} />
      <div className="layout-inspector-actions">
        {addable.length > 0 && (
          <Dropdown
            aria-label="Add column"
            value=""
            onChange={(event) => {
              if (event.target.value) onChange([...columns, { key: event.target.value }]);
            }}
          >
            <option value="">+ Add column</option>
            {addable.map((column) => (
              <option key={column.key} value={column.key}>
                {column.label}
              </option>
            ))}
          </Dropdown>
        )}
        {reset}
      </div>
    </div>
  );
}
