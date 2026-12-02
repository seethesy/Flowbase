import { useState } from "react";
import { Columns3 } from "lucide-react";
import { controlColumns, DELETE_COLUMN, layoutTables, type ColumnConfig } from "../../../shared/layout";
import { Button } from "../../components/ui/button";
import { ColumnPicker } from "./column-picker";
import { FloatingPopover } from "./floating-popover";
import type { CodeColumn } from "./table-layout";

// The Columns button above a table in edit mode (edit chrome, not wrapped in <T>).
export default function ColumnsEditor({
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
  const [open, setOpen] = useState(false);
  const target = layoutTables[tableKey];
  // A table with no source has no fields to pick (FLOW-296): only its column
  // widths change, and Reset clears them. One with codePicker (FLOW-404) picks
  // among its code columns.
  if (!target.source && !target.codePicker)
    return (
      <div className="layout-columns-editor">
        <Button variant="ghost" disabled={!custom} onClick={onReset}>
          Reset columns
        </Button>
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
  return (
    <div className="layout-columns-editor">
      <Button variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Columns3 size={16} />
        Columns
      </Button>
      {open && (
        // Drawn above the page so the card never clips it (FLOW-423).
        <FloatingPopover className="layout-columns-popover" label="Columns" onClose={() => setOpen(false)}>
          <ColumnPicker
            source={source}
            columns={columns}
            locked={target.locked}
            controls={controls}
            onChange={onChange}
            extra={[
              ...codeColumns.filter((column) => controls[column.key] && !target.locked.includes(column.key)).map((column) => column.key),
              ...(target.deletable ? [DELETE_COLUMN] : []),
            ]}
          />
          <div className="form-actions">
            <Button variant="ghost" disabled={!custom} onClick={onReset}>
              Reset columns
            </Button>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Done
            </Button>
          </div>
        </FloatingPopover>
      )}
    </div>
  );
}

