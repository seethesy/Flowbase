import { cardPresetNames } from "../../../shared/card-presets";
import { elementKinds, elementName } from "./element-kinds";
import type { pageTextVariants } from "../../../shared/layout";
import type { AddWhat } from "./editor-context";

// The free-text boxes' names (FLOW-255), for view and edit mode. Kept apart
// from the box editor so viewing a page doesn't load it. Edit chrome: not
// wrapped in <T>.
export const variantNames: Record<(typeof pageTextVariants)[number], string> = {
  heading: elementKinds.heading.name,
  text: elementKinds.text.name,
  note: elementKinds.note.name,
  divider: elementKinds.divider.name,
  button: elementKinds.button.name,
  list: elementKinds.list.name,
};

// An Add panel tile's name (FLOW-465), in its tile and in messages. A custom
// card is "Rows" (FLOW-529).
export const addName = (what: AddWhat) =>
  what.kind === "card" ? (what.preset && what.preset !== "soft" ? `${elementName("card")} · ${cardPresetNames[what.preset]}` : elementName("card")) : elementName(what.kind === "text" ? what.variant : what.kind);
