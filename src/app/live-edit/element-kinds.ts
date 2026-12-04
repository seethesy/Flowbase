import type { LayoutBlock, LayoutBox } from "../../../shared/layout";
import type { SelectionKind } from "./editor-context";

// One description per element, independent of the saved layout format. The
// page/box profiles preserve today's capabilities; future tickets can change
// an entry without adding another inspector or toolbar branch.
export type InspectorTabId = "content" | "layout" | "style" | "visibility";
export type StyleKind = "card" | "box" | "inline" | "button";
type Profile = { tabs: readonly InspectorTabId[]; actions: readonly string[]; style?: StyleKind; styles?: readonly string[] };
type ElementDescription = Profile & {
  name: string;
  style: StyleKind;
  styles: readonly string[];
  textSizes?: { small: string; normal: string; large: string };
  page?: Profile;
  box?: Profile;
};
const full: InspectorTabId[] = ["content", "layout", "style", "visibility"];
const inline: InspectorTabId[] = ["content", "style", "visibility"];
const gridActions = ["edit", "move", "lock", "hide", "forward", "back", "delete"];
const surface = ["fill", "text", "border", "corners", "spacing", "accent"];
const cardStyles = [...surface, "shadow", "presets", "titleSize"];
const boxStyles = [...surface, "shadow", "presets"];
const page = { tabs: full, actions: gridActions, style: "card" as const, styles: cardStyles };
const box = { tabs: full, actions: ["edit", "move", "lock", "forward", "back", "delete"], style: "box" as const, styles: boxStyles };
// Existing title-size CSS presets; M leaves the element's own size intact.
const sizes = { small: "0.95rem", normal: "inherit", large: "1.5rem" };
const entry = (name: string, style: StyleKind, tabs: readonly InspectorTabId[], actions: readonly string[], textSizes?: ElementDescription["textSizes"]): ElementDescription =>
  ({ name, style, tabs, actions, styles: style === "card" ? cardStyles : style === "box" ? boxStyles : style === "button" ? [...surface.filter((option) => option !== "accent"), "buttonShape", "buttonSize", "buttonColors"] : surface, textSizes });
export const elementKinds = {
  block: entry("Card", "card", full, gridActions, sizes),
  card: entry("Card", "card", full, gridActions, sizes),
  fields: entry("Fields", "card", full, gridActions, sizes),
  "table-card": entry("Table", "card", full, gridActions, sizes),
  box: entry("Box", "box", full, gridActions, sizes),
  field: entry("Field box", "box", full, ["move", "lock", "hide", "forward", "back", "delete"], sizes),
  heading: { ...entry("Heading", "inline", inline, ["words", "style", "delete"], sizes), page, box },
  text: { ...entry("Text", "inline", ["content", "visibility"], ["words", "delete"], sizes), page, box },
  note: { ...entry("Note", "box", full, gridActions, sizes), page, box },
  divider: { ...entry("Divider", "box", full, gridActions), page },
  button: entry("Button", "button", inline, ["edit", "left", "right", "hide", "delete"], sizes),
  filters: entry("Filter bar", "inline", inline, ["edit", "hide"]),
  table: entry("Table", "inline", ["content", "visibility"], ["edit", "hide", "delete"], sizes),
  hint: entry("Hint text", "inline", ["content", "visibility"], ["words", "delete"], sizes),
  list: entry("List", "inline", inline, ["edit", "hide"], sizes),
  row: entry("Row", "inline", [], []),
  cell: entry("Cell", "inline", [], []),
  stack: entry("Stack", "inline", [], []),
} satisfies Record<SelectionKind, ElementDescription> & Record<string, ElementDescription>;
export type ElementKind = keyof typeof elementKinds;
export type ElementContext = "page" | "box";
export function describeElement(kind: ElementKind, context?: ElementContext): ElementDescription {
  const description: ElementDescription = elementKinds[kind];
  return { ...description, ...(context && description[context]) };
}
export const elementName = (kind: ElementKind, label?: string) => label || elementKinds[kind].name;
export const blockElementKind = (block: LayoutBlock): ElementKind => block.kind === "text" ? block.variant : block.kind === "card" ? (block.card.display.type === "boxes" ? "fields" : "card") : "block";
export const boxElementKind = (box: LayoutBox): ElementKind => box.kind;
