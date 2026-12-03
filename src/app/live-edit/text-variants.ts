import type { textVariants } from "../../../shared/layout";

// The free-text boxes' names (FLOW-255), for view and edit mode. Kept apart
// from the box editor so viewing a page doesn't load it. Edit chrome: not
// wrapped in <T>.
export const variantNames: Record<(typeof textVariants)[number], string> = {
  heading: "Heading",
  text: "Text",
  note: "Note",
};
