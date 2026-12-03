import type { pageTextVariants } from "../../../shared/layout";
import type { AddWhat } from "./editor-context";

// The free-text boxes' names (FLOW-255), for view and edit mode. Kept apart
// from the box editor so viewing a page doesn't load it. Edit chrome: not
// wrapped in <T>.
export const variantNames: Record<(typeof pageTextVariants)[number], string> = {
  heading: "Heading",
  text: "Text",
  note: "Note",
  divider: "Divider",
};

// An Add panel tile's name (FLOW-465), in its tile and in messages.
export const addName = (what: AddWhat) =>
  what.kind === "card" ? (what.preset ? `Card · ${what.preset}` : "Card") : what.kind === "table" ? "Table" : what.kind === "fields" ? "Fields" : variantNames[what.variant];
