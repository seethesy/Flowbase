import { associatedItemViewSchema, associatedItemsInputSchema, masterItemLookupSchema, type AssociatedItem } from "../../shared/associated-items";
import { request } from "./core";

const path = (source: "recipe" | "bar", id: string) => source === "recipe"
  ? `/api/recipes/${encodeURIComponent(id)}/associated-items`
  : `/api/inventory/items/${encodeURIComponent(id)}/associated-items`;

export const associatedItemsApi = {
  lookup: () => request(masterItemLookupSchema, "/api/inventory/master-items"),
  list: (source: "recipe" | "bar", id: string) => request(associatedItemViewSchema.array(), path(source, id)),
  save: (source: "recipe" | "bar", id: string, rows: AssociatedItem[]) =>
    request(associatedItemViewSchema.array(), path(source, id), "PUT", associatedItemsInputSchema.parse(rows)),
};
