import { useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Dropdown } from "../../components/ui/Dropdown";
import { Button, DataTable, FilterBar, Section, ErrorText } from "../../components/shared";
import { LayoutItem, LayoutRow } from "../../app/live-edit/layout-row";
import { usePageLayoutContext } from "../../app/live-edit/layout-state";
import { useResource } from "../../app/useResource";
import { T } from "../../app/copy";
import { usePermissions } from "../../app/permissions";
import { inventoryCategoriesApi } from "../../services/inventory-categories";

const kinds = ["rental", "ingredient", "bar", "supply", "service"];

// Settings › Records › Categories and types (FLOW-472; a page before): the Add
// category form is the card's first row, then each category with its types.
export function CategoriesCard() {
  const layout = usePageLayoutContext();
  const tableMode = Boolean(layout?.editing || layout?.doc?.tables["settings.categories"]);
  const { can } = usePermissions();
  const catalog = useResource(["inventory-categories"], inventoryCategoriesApi.list);
  const [kind, setKind] = useState("rental");
  const [name, setName] = useState("");
  const [typeNames, setTypeNames] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const run = async (work: () => Promise<unknown>) => {
    setError("");
    try { await work(); await catalog.refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
  };
  const categories = (catalog.data?.categories ?? []).filter((row) => row.kind === kind);
  type Category = NonNullable<typeof catalog.data>["categories"][number];
  const columns: ColumnDef<Category, unknown>[] = [
    { accessorKey: "name", header: "Category", cell: ({ row }) => <input aria-label={`Rename ${row.original.name}`} defaultValue={row.original.name} key={row.original.id + row.original.name}
      onBlur={(event) => { const next = event.target.value.trim(); if (next && next !== row.original.name) void run(() => inventoryCategoriesApi.updateCategory(row.original.id, { name: next })); }} /> },
    { accessorKey: "kind", header: "Kind" },
    { id: "types", header: "Types", enableSorting: false, cell: ({ row }) => <ul>{(catalog.data?.types ?? []).filter((type) => type.categoryId === row.original.id).map((type) => <li key={type.id}>
      <input aria-label={`Rename ${type.name}`} defaultValue={type.name} key={type.id + type.name}
        onBlur={(event) => { const next = event.target.value.trim(); if (next && next !== type.name) void run(() => inventoryCategoriesApi.updateType(type.id, { name: next })); }} />
      <Button variant="outline" onClick={() => void run(() => inventoryCategoriesApi.updateType(type.id, { sortOrder: Math.max(0, type.sortOrder - 1) }))}><T id="inventory-categories.move-up">Move up</T></Button>
      <Button variant="outline" onClick={() => void run(() => inventoryCategoriesApi.updateType(type.id, { sortOrder: type.sortOrder + 1 }))}><T id="inventory-categories.move-down">Move down</T></Button>
      <Button variant="outline" onClick={() => void run(() => inventoryCategoriesApi.updateType(type.id, { archived: true }))}><T id="inventory-categories.archive">Archive</T></Button>
    </li>)}</ul> },
    { id: "actions", header: "", enableSorting: false, cell: ({ row }) => <span className="settings-actions">
      <Button variant="outline" onClick={() => void run(() => inventoryCategoriesApi.updateCategory(row.original.id, { sortOrder: Math.max(0, row.original.sortOrder - 1) }))}><T id="inventory-categories.move-up">Move up</T></Button>
      <Button variant="outline" onClick={() => void run(() => inventoryCategoriesApi.updateCategory(row.original.id, { sortOrder: row.original.sortOrder + 1 }))}><T id="inventory-categories.move-down">Move down</T></Button>
      <Button variant="outline" onClick={() => void run(() => inventoryCategoriesApi.updateCategory(row.original.id, { archived: true }))}><T id="inventory-categories.archive">Archive</T></Button>
      <input aria-label={`New type for ${row.original.name}`} value={typeNames[row.original.id] ?? ""}
        onChange={(event) => setTypeNames((current) => ({ ...current, [row.original.id]: event.target.value }))} />
      <Button disabled={!typeNames[row.original.id]?.trim()} onClick={() => void run(async () => {
        await inventoryCategoriesApi.createType(row.original.id, typeNames[row.original.id].trim());
        setTypeNames((current) => ({ ...current, [row.original.id]: "" }));
      })}><T id="inventory-categories.add-type">Add type</T></Button>
    </span> },
  ];
  if (!can("inventory.sections")) return <p role="alert"><T id="inventory-categories.forbidden">Only Admins can manage inventory categories.</T></p>;
  return <Section title={<T id="inventory-categories.categories-and-types">Categories and types</T>} collapsible>
    <LayoutRow rowKey="categories.hint"><p className="settings-hint"><T id="inventory-categories.subtitle">Manage categories and their types. Move items before archiving an entry in use.</T></p></LayoutRow>
    <ErrorText message={error} />
    <div className="form-grid"><LayoutRow rowKey="categories.controls">
      <LayoutItem id="settings.categories.kind" name="Kind"><Dropdown aria-label="Kind" value={kind} onValueChange={setKind}>
        {kinds.map((entry) => <option key={entry} value={entry}>{entry}</option>)}
      </Dropdown></LayoutItem>
      <LayoutItem id="settings.categories.new-name" name="New category name"><input aria-label="New category name" value={name} onChange={(event) => setName(event.target.value)} /></LayoutItem>
      <LayoutItem id="inventory-categories.create" name="Add category"><Button disabled={!name.trim()} onClick={() => void run(async () => { await inventoryCategoriesApi.createCategory(kind, name.trim()); setName(""); })}>
        <T id="inventory-categories.create">Add category</T>
      </Button></LayoutItem></LayoutRow>
    </div>
    {tableMode && <><FilterBar table="settings.categories">{null}</FilterBar>
      <DataTable copyKey="settings.categories" data={categories} columns={columns} label={<T id="inventory-categories.categories-and-types">Categories and types</T>} /></>}
    {catalog.error && <p role="alert">{catalog.error}</p>}
    {!tableMode && categories.map((category) => {
      const types = (catalog.data?.types ?? []).filter((row) => row.categoryId === category.id);
      return <div key={category.id} className="settings-category">
        <h3>{category.name}</h3>
        <div className="form-grid">
          <input aria-label={`Rename ${category.name}`} defaultValue={category.name} key={category.id + category.name}
            onBlur={(event) => { const next = event.target.value.trim(); if (next && next !== category.name) void run(() => inventoryCategoriesApi.updateCategory(category.id, { name: next })); }} />
          <Button variant="outline" onClick={() => void run(() => inventoryCategoriesApi.updateCategory(category.id, { sortOrder: Math.max(0, category.sortOrder - 1) }))}><T id="inventory-categories.move-up">Move up</T></Button>
          <Button variant="outline" onClick={() => void run(() => inventoryCategoriesApi.updateCategory(category.id, { sortOrder: category.sortOrder + 1 }))}><T id="inventory-categories.move-down">Move down</T></Button>
          <Button variant="outline" onClick={() => void run(() => inventoryCategoriesApi.updateCategory(category.id, { archived: true }))}><T id="inventory-categories.archive">Archive</T></Button>
        </div>
        <ul>
          {types.map((type) => <li key={type.id}>
            <input aria-label={`Rename ${type.name}`} defaultValue={type.name} key={type.id + type.name}
              onBlur={(event) => { const next = event.target.value.trim(); if (next && next !== type.name) void run(() => inventoryCategoriesApi.updateType(type.id, { name: next })); }} />
            <Button variant="outline" onClick={() => void run(() => inventoryCategoriesApi.updateType(type.id, { sortOrder: Math.max(0, type.sortOrder - 1) }))}><T id="inventory-categories.move-up">Move up</T></Button>
            <Button variant="outline" onClick={() => void run(() => inventoryCategoriesApi.updateType(type.id, { sortOrder: type.sortOrder + 1 }))}><T id="inventory-categories.move-down">Move down</T></Button>
            <Button variant="outline" onClick={() => void run(() => inventoryCategoriesApi.updateType(type.id, { archived: true }))}><T id="inventory-categories.archive">Archive</T></Button>
          </li>)}
        </ul>
        <div className="form-grid">
          <input aria-label={`New type for ${category.name}`} value={typeNames[category.id] ?? ""}
            onChange={(event) => setTypeNames((current) => ({ ...current, [category.id]: event.target.value }))} />
          <Button disabled={!typeNames[category.id]?.trim()} onClick={() => void run(async () => {
            await inventoryCategoriesApi.createType(category.id, typeNames[category.id].trim());
            setTypeNames((current) => ({ ...current, [category.id]: "" }));
          })}><T id="inventory-categories.add-type">Add type</T></Button>
        </div>
      </div>;
    })}
  </Section>;
}
