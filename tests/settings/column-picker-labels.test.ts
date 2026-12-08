import { describe, expect, it } from "vitest";
import { fieldRegistry } from "../../shared/fields";
import { layoutTables } from "../../shared/layout";
import { columnPickerRows } from "../../src/app/live-edit/column-labels";
import { placePopover } from "../../src/app/live-edit/floating-popover";

describe("Columns menu names (FLOW-423)", () => {
  it("no source's registry has two fields with one label", () => {
    for (const source of Object.values(fieldRegistry)) {
      const labels = source.fields.map((field) => field.label.toLowerCase());
      expect(new Set(labels).size, source.key).toBe(labels.length);
    }
  });

  it("qualifies a registry field named like one of the table's own columns", () => {
    const rows = columnPickerRows({
      fields: fieldRegistry.inventory.fields,
      columns: [{ key: "name" }, { key: "onHand" }],
      controls: { onHand: "On hand", categoryId: "Category" },
      extra: ["categoryId"],
      sourceLabel: "Inventory",
    });
    const labels = rows.map((row) => row.label);
    expect(new Set(labels.map((label) => label.toLowerCase())).size).toBe(labels.length);
    expect(labels).toContain("On hand");
    expect(labels).toContain("On hand (Inventory)");
    expect(labels).toContain("Category");
    // FLOW-728: the old free-text category is named Category too.
    expect(labels).toContain("Category (Inventory)");
    expect(labels).not.toContain("Legacy category");
  });

  it("hides only fields of the table's own source (FLOW-728)", () => {
    for (const [key, table] of Object.entries(layoutTables))
      for (const field of table.hiddenFields ?? [])
        expect(Boolean(table.source && fieldRegistry[table.source].fields.some((each) => each.key === field)), `${key}: ${field}`).toBe(true);
    expect(layoutTables["inventory-lists.inventory-list"].hiddenFields).toEqual(["category"]);
    expect(layoutTables["inventory-lists.ingredient-list"].hiddenFields).toEqual(["category"]);
  });

  it("numbers two code columns with one header", () => {
    const rows = columnPickerRows({ fields: [], columns: [{ key: "a" }, { key: "b" }], controls: { a: "Total", b: "Total" }, extra: [] });
    expect(rows.map((row) => row.label)).toEqual(["Total", "Total (2)"]);
  });
});

describe("floating popover placement (FLOW-423)", () => {
  const viewport = { width: 1000, height: 600 };
  it("opens under its button when there is room", () => {
    const at = placePopover({ top: 100, bottom: 130, left: 50, right: 150 }, { width: 260, height: 300 }, viewport, "below");
    expect(at).toMatchObject({ left: 50, top: 134 });
    expect(at.maxHeight).toBeGreaterThanOrEqual(300);
  });
  it("flips above near the bottom of the screen", () => {
    const at = placePopover({ top: 500, bottom: 530, left: 50, right: 150 }, { width: 260, height: 300 }, viewport, "below");
    expect(at.top).toBeUndefined();
    expect(at.bottom).toBe(600 - 496);
    expect(at.maxHeight).toBe(488);
  });
  it("stays inside the right edge", () => {
    const at = placePopover({ top: 100, bottom: 130, left: 900, right: 990 }, { width: 260, height: 100 }, viewport, "below");
    expect(at.left).toBe(1000 - 8 - 260);
  });
  it("caps a long menu to the space below so it scrolls inside", () => {
    const at = placePopover({ top: 100, bottom: 130, left: 50, right: 150 }, { width: 260, height: 2000 }, viewport, "below");
    expect(at.top).toBe(134);
    expect(at.maxHeight).toBe(600 - 8 - 134);
  });
});
