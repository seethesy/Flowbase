import type { BlockStyle } from "./layout";
export { readableText } from "./contrast";

// An organizer's look (FLOW-547): four presets, each drawn in the organizer's
// accent color (default brand green), so one preset covers every color.
// - Soft (the default): white, hairline border, soft shadow, 10 px corners.
// - Outline: white, 1.5 px border in the accent color, no shadow.
// - Stripe: white, hairline border, 4 px left edge in the accent color.
// - Oreo: a title band in the accent color with white title text.
// Changing any option below the presets makes the look "Custom" and keeps the
// change; picking a preset again resets those options.
export type CardPreset = NonNullable<BlockStyle["preset"]>;
export const cardPresetNames: Record<CardPreset, string> = { soft: "Soft", outline: "Outline", stripe: "Stripe", oreo: "Oreo" };
export const DEFAULT_ACCENT = "#327459";

// Options a preset keeps: its accent, and what other tabs set (spacing in the
// Layout tab, FLOW-534; a text's own look, FLOW-525).
const keptKeys = ["accent", "padding", "paddingPx", "margin", "font"] as const satisfies readonly (keyof BlockStyle)[];
const kept = new Set<string>(["preset", ...keptKeys]);

// The style a preset gives, keeping the accent and spacing of `from`.
export function presetStyle(preset: CardPreset, from: BlockStyle | undefined): BlockStyle {
  const next: BlockStyle = { preset };
  for (const key of keptKeys) if (from?.[key] !== undefined) Object.assign(next, { [key]: from[key] });
  return next;
}

// Saved looks from before FLOW-547 (they still render as they did).
// Standard was { border: "#d6ddd8", radius: "large", padding: "normal" }; its
// padding is spacing, which presets keep.
const legacyStandard: BlockStyle = { border: "#d6ddd8", radius: "large" };
const same = (a: object, b: object) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

// Which preset chip a style shows: a preset with nothing changed below it,
// Soft for the default look and for a card saved as Standard, else "custom"
// (Elevated, Minimal and the other older looks too).
export function presetOf(style: BlockStyle | undefined): CardPreset | "custom" {
  const extra = Object.keys(style ?? {}).filter((key) => !kept.has(key));
  if (style?.preset) return extra.length ? "custom" : style.preset;
  if (!extra.length && !style?.accent) return "soft";
  const rest = Object.fromEntries(Object.entries(style ?? {}).filter(([key]) => key === "accent" || !kept.has(key)));
  return same(rest, legacyStandard) ? "soft" : "custom";
}

// A button's size (FLOW-547): heights 28 / 34 / 40 px.
export const buttonSizePx = {
  small: { height: 28, padX: 10, font: 12 },
  normal: { height: 34, padX: 14, font: 13 },
  large: { height: 40, padX: 18, font: 15 },
} as const;
export const buttonRadius = { rounded: "8px", pill: "999px", square: "0px" } as const;
