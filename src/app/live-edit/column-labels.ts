import type { FieldDef } from "../../../shared/fields";
import type { ColumnConfig } from "../../../shared/layout";

// The rows of a table's Columns menu (FLOW-254): its visible columns in their
// order, then its hidden code-only columns, then every hidden registry field.
// No two rows share a name (FLOW-423): a registry field named like one of the
// table's own columns is qualified with its source ("On hand (Inventory)").
export function columnPickerRows({
  fields,
  columns,
  controls,
  extra,
  sourceLabel,
}: {
  fields: FieldDef[];
  columns: ColumnConfig[];
  controls: Record<string, string>;
  extra: string[];
  sourceLabel?: string;
}): { key: string; label: string }[] {
  const shown = new Set(columns.map((column) => column.key));
  const codeNames = new Set(Object.values(controls).map((name) => name.toLowerCase()));
  const fieldLabel = (field: FieldDef) =>
    codeNames.has(field.label.toLowerCase()) && sourceLabel ? `${field.label} (${sourceLabel})` : field.label;
  const label = (key: string) => {
    if (controls[key]) return controls[key];
    const field = fields.find((candidate) => candidate.key === key);
    return field ? fieldLabel(field) : key;
  };
  const rows = [
    ...columns.map((column) => ({ key: column.key, label: label(column.key) })),
    ...extra.filter((key) => !shown.has(key)).map((key) => ({ key, label: label(key) })),
    ...fields.filter((field) => !shown.has(field.key)).map((field) => ({ key: field.key, label: fieldLabel(field) })),
  ];
  // Anything still alike (two code columns with one header) gets a number.
  const counts = new Map<string, number>();
  return rows.map((row) => {
    const name = row.label.toLowerCase();
    const seen = (counts.get(name) ?? 0) + 1;
    counts.set(name, seen);
    return seen === 1 ? row : { ...row, label: `${row.label} (${seen})` };
  });
}
