import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { TestAuth } from "../auth-provider";
import { choose } from "../dropdown-helpers";
import { PullAddRow, PullWarning } from "../../src/features/events/event-preparation";

// FLOW-478: the pull list's type-ahead add row and its warning icon.
const groups = [
  { group: "kitchen_equipment", label: "Kitchen equipment" },
  { group: "decor", label: "Decor" },
  { group: "supplies", label: "Supplies" },
];
const inventory = [
  { id: "a0000000-0000-4000-8000-000000000001", name: "Chafing dish", kind: "rental", subtype: "equipment", totalQuantity: 12 },
  { id: "a0000000-0000-4000-8000-000000000002", name: "Gold chafer", kind: "rental", subtype: "decor", totalQuantity: 4 },
  { id: "a0000000-0000-4000-8000-000000000003", name: "Vase", kind: "rental", subtype: "decor", totalQuantity: 30 },
];

function setup() {
  const onAdd = vi.fn(async () => true);
  render(<TestAuth><PullAddRow groups={groups} inventory={inventory} onAdd={onAdd} /></TestAuth>);
  return { onAdd, user: userEvent.setup() };
}

it("lists matching items with their on-hand count; Enter picks the first, Tab goes to notes and Enter adds", async () => {
  const { onAdd, user } = setup();
  await user.click(screen.getByLabelText("New line quantity"));
  await user.keyboard("4");
  await user.tab();
  expect(screen.getByRole("combobox", { name: "New line item" })).toHaveFocus();
  await user.keyboard("chaf");
  const options = screen.getAllByRole("option");
  expect(options.map((o) => o.textContent)).toEqual(["Chafing dish12 on hand", "Gold chafer4 on hand"]);
  expect(options[0]).toHaveAttribute("aria-selected", "true");
  await user.keyboard("{Enter}");
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(screen.getByRole("combobox", { name: "New line item" })).toHaveValue("Chafing dish");
  await user.tab();
  expect(screen.getByLabelText("New line notes")).toHaveFocus();
  await user.keyboard("spare fuel{Enter}");
  expect(onAdd).toHaveBeenCalledWith({
    group: "kitchen_equipment",
    itemId: inventory[0].id,
    name: "",
    quantity: 4,
    notes: "spare fuel",
  });
  // Ready for the next line: cleared, focus back on the quantity.
  expect(screen.getByLabelText("New line quantity")).toHaveFocus();
  expect(screen.getByRole("combobox", { name: "New line item" })).toHaveValue("");
});

it("moves the highlight with the arrow keys and sets the Category to the picked item's group", async () => {
  const { onAdd, user } = setup();
  await user.click(screen.getByRole("combobox", { name: "New line item" }));
  await user.keyboard("chaf{ArrowDown}");
  expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");
  await user.keyboard("{ArrowDown}");
  expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");
  await user.keyboard("{ArrowUp}{Enter}{Enter}");
  expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ group: "decor", itemId: inventory[1].id, quantity: null }));
});

it("keeps a Category the person chose over the item's group", async () => {
  const { onAdd, user } = setup();
  await choose(user, screen.getByRole("combobox", { name: "Category" }), "supplies");
  await user.click(screen.getByRole("combobox", { name: "New line item" }));
  await user.keyboard("vase{Enter}{Enter}");
  expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ group: "supplies", itemId: inventory[2].id }));
});

it("adds a typed name that matches no item as an unlinked line", async () => {
  const { onAdd, user } = setup();
  await user.click(screen.getByRole("combobox", { name: "New line item" }));
  await user.keyboard("Balloon arch kit");
  expect(screen.queryByRole("listbox")).toBeNull();
  await user.keyboard("{Enter}");
  expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ itemId: null, name: "Balloon arch kit" }));
});

it("closes the suggestions on Escape so Enter adds the typed name", async () => {
  const { onAdd, user } = setup();
  await user.click(screen.getByRole("combobox", { name: "New line item" }));
  await user.keyboard("Vas{Escape}");
  expect(screen.queryByRole("listbox")).toBeNull();
  await user.keyboard("{Enter}");
  expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ itemId: null, name: "Vas" }));
});

it("names the warning icon with its reason", () => {
  render(<TestAuth><PullWarning>Not linked to an Inventory item.</PullWarning></TestAuth>);
  expect(screen.getByRole("img", { name: "Not linked to an Inventory item." })).toHaveAttribute("tabindex", "0");
});
