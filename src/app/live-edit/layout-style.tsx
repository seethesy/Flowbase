import { elementKinds, type StyleKind } from "./element-kinds";
import { useState } from "react";
import {
  contrastRatio,
  DEFAULT_BACKGROUND,
  DEFAULT_TEXT,
  MIN_CONTRAST,
  presetPx,
  radiusOptions,
  SPACING_MAX,
  shadowOptions,
  styleContrastOk,
  type BlockStyle,
} from "../../../shared/layout";
import { buttonContrastOk, DEFAULT_BUTTON_FILL, DEFAULT_BUTTON_TEXT } from "../../../shared/contrast";
import { ColorField, SizePick, SpacingField, blockSpacing, boxSpacing, inlineSpacing } from "./inspector-controls";
export { Choice, SpacingField as SpacingControl, blockSpacing, boxSpacing, inlineSpacing, hasCustomSpacing } from "./inspector-controls";
export type { SpacingDefaults } from "./inspector-controls";

// The look of a block, box, heading or button: text and background colors (FLOW-253), border,
// corners, padding, title bar, accent stripe and presets (FLOW-278). Colors:
// the shared ColorField (FLOW-456: Flowbase colors, Your colors, a hex input
// and Default). Text color reaches headings, labels, values and free text; links,
// status pills and buttons keep their own colors (see .layout-styled in
// globals.css). Edit chrome, so its wording isn't wrapped in <T>.

// Named looks (FLOW-278; FLOW-459: Card is now Standard, with Elevated and
// Minimal beside it): each sets the whole style; Default clears it.
export const stylePresets: { name: string; style: BlockStyle }[] = [
  { name: "Standard", style: { border: "#d6ddd8", radius: "large", padding: "normal" } },
  { name: "Elevated", style: { border: "none", radius: "large", padding: "normal", shadow: "large" } },
  { name: "Minimal", style: { border: "#e8ede9", radius: "small", padding: "compact", shadow: "none" } },
  { name: "Plain", style: { border: "none", padding: "compact", radius: "none" } },
  { name: "Highlight", style: { background: "#edf3ee", accent: "#327459", radius: "large", padding: "roomy" } },
  { name: "Warning", style: { text: "#92400e", background: "#fef3c7", accent: "#b45309", border: "#f59e0b", radius: "small" } },
];

// Drops undefined options; no option left means the default look.
export function cleanStyle(style: BlockStyle): BlockStyle | undefined {
  const next = Object.fromEntries(Object.entries(style).filter(([, value]) => value !== undefined && value !== false)) as BlockStyle;
  return Object.keys(next).length ? next : undefined;
}

// Button presets (FLOW-460): each sets the fill, words and border; Default
// clears them. Hover is derived from the fill (about 10% darker).
export const buttonPresets: { name: string; fill: string; text: string; border: string }[] = [
  { name: "Primary", fill: "#327459", text: "#ffffff", border: "#327459" },
  { name: "Indigo", fill: "#4f46e5", text: "#ffffff", border: "#4f46e5" },
  { name: "Outline", fill: "#ffffff", text: "#202c27", border: "#dbe3dc" },
  { name: "Soft green", fill: "#e3efe7", text: "#20543f", border: "#e3efe7" },
  { name: "Amber", fill: "#fef3c7", text: "#92400e", border: "#f59e0b" },
  { name: "Dark", fill: "#202c27", text: "#ffffff", border: "#202c27" },
  { name: "Red", fill: "#a91e34", text: "#ffffff", border: "#a91e34" },
];

// What the Style tab offers (FLOW-459/460): a card (presets, title bar,
// shadow), a box in a card, an inline item (a heading or a filter bar), or a
// button (its colors, then the look around it).
export type { StyleKind } from "./element-kinds";

const contrastMessage = (ratio: number) =>
  `These colors are hard to read (${ratio.toFixed(1)}:1; needs ${MIN_CONTRAST}:1). Pick colors further apart to save.`;

export function ButtonColors({ style, onChange }: { style: BlockStyle | undefined; onChange: (style: BlockStyle | undefined) => void }) {
  const [version, setVersion] = useState(0);
  const set = (values: Partial<BlockStyle>) => onChange(cleanStyle({ ...style, ...values }));
  const ok = buttonContrastOk(style);
  const ratio = contrastRatio(style?.buttonText ?? DEFAULT_BUTTON_TEXT, style?.buttonFill ?? DEFAULT_BUTTON_FILL);
  const fill = style?.buttonFill;
  return (
    <div className="layout-button-colors" role="group" aria-label="Button colors">
      <fieldset className="layout-style-choice">
        <legend>Button colors</legend>
        {buttonPresets.map((preset) => (
          <button
            type="button"
            key={preset.name}
            aria-pressed={fill === preset.fill && style?.buttonText === preset.text && style?.buttonBorder === preset.border}
            onClick={() => {
              set({ buttonFill: preset.fill, buttonText: preset.text, buttonBorder: preset.border });
              setVersion((n) => n + 1);
            }}
          >
            <span className="layout-button-swatch" style={{ background: preset.fill, color: preset.text, borderColor: preset.border }} aria-hidden="true">
              Aa
            </span>
            {preset.name}
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            set({ buttonFill: undefined, buttonText: undefined, buttonBorder: undefined });
            setVersion((n) => n + 1);
          }}
        >
          Default colors
        </button>
      </fieldset>
      <ColorField key={`fill-${version}`} label="Button fill" value={style?.buttonFill} onChange={(value) => set({ buttonFill: value })} />
      <ColorField key={`words-${version}`} label="Button text" value={style?.buttonText} onChange={(value) => set({ buttonText: value })} />
      <ColorField key={`border-${version}`} label="Button border" value={style?.buttonBorder} onChange={(value) => set({ buttonBorder: value })} />
      <p className="muted layout-inspector-hint">Hover is the fill, about 10% darker.</p>
      {!ok && (
        <p role="alert" className="live-copy-error">
          {contrastMessage(ratio)}
        </p>
      )}
    </div>
  );
}

// The Style tab's contents (FLOW-459): presets, colors from the palette
// (FLOW-456), border, corners, shadow, spacing (FLOW-430) and, for a card, its
// title; the 4.5:1 guard. Every change applies at once (Undo takes it back).
// The inspector's names for style options, for the "Mixed" note (FLOW-467).
const styleOptionNames: Record<string, string> = {
  text: "Text color", background: "Background color", border: "Border", accent: "Accent stripe",
  radius: "Corners", radiusPx: "Corners", shadow: "Shadow", titleSize: "Title size", titleHidden: "Title bar",
  padding: "Spacing", paddingPx: "Spacing", margin: "Spacing", borderWidth: "Spacing", borderStyle: "Spacing",
  buttonFill: "Button fill", buttonText: "Button text", buttonBorder: "Button border",
};
export function StylePanel({
  style,
  onChange,
  kind = "card",
  mixed,
  spacing: showSpacing = true,
}: {
  style: BlockStyle | undefined;
  onChange: (style: BlockStyle | undefined) => void;
  kind?: StyleKind;
  // FLOW-534: false where the element's Layout tab has its spacing instead.
  spacing?: boolean;
  // FLOW-467: with several elements selected, the options that differ show
  // "Mixed"; changing one sets it for all.
  mixed?: ReadonlySet<string>;
}) {
  const label = (text: string, ...keys: (keyof BlockStyle)[]) => (keys.some((key) => mixed?.has(key)) ? `${text} (Mixed)` : text);
  // Bumped by a preset or Default, so the hex inputs show the new colors.
  const [version, setVersion] = useState(0);
  const set = <K extends keyof BlockStyle>(key: K, value: BlockStyle[K] | undefined) =>
    onChange(cleanStyle({ ...style, [key]: value }));
  const patch = (values: Partial<BlockStyle>) => onChange(cleanStyle({ ...style, ...values }));
  const ok = styleContrastOk({ text: style?.text, background: style?.background });
  const ratio = contrastRatio(style?.text ?? DEFAULT_TEXT, style?.background ?? DEFAULT_BACKGROUND);
  const options = elementKinds[kind === "inline" ? "heading" : kind === "card" ? "block" : kind].styles;
  const spacing = kind === "box" ? boxSpacing : kind === "card" ? blockSpacing : inlineSpacing;
  const buttonValues = (from: BlockStyle | undefined) =>
    from ? { buttonFill: from.buttonFill, buttonText: from.buttonText, buttonBorder: from.buttonBorder } : {};
  return (
    <div className="layout-style-panel" onClick={(event) => event.stopPropagation()}>
      {mixed && mixed.size > 0 && (
        <p className="muted layout-inspector-hint layout-mixed">{`Mixed: ${[...new Set([...mixed].map((key) => styleOptionNames[key] ?? key))].join(", ")} differ between the selected elements. A change you make here applies to all of them.`}</p>
      )}
      {options.includes("buttonColors") && <ButtonColors style={style} onChange={onChange} />}
      {options.includes("buttonColors") && <h4 className="layout-inspector-subhead">Around the button</h4>}
      {options.includes("presets") && (
        <fieldset className="layout-style-choice">
          <legend>Presets</legend>
          {stylePresets.map((preset) => (
            <button
              type="button"
              key={preset.name}
              onClick={() => {
                onChange({ ...preset.style });
                setVersion((n) => n + 1);
              }}
            >
              {preset.name}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              onChange(undefined);
              setVersion((n) => n + 1);
            }}
          >
            Default look
          </button>
        </fieldset>
      )}
      {!options.includes("presets") && (
        <button
          type="button"
          className="layout-inspector-action"
          onClick={() => {
            onChange(cleanStyle(buttonValues(style)));
            setVersion((n) => n + 1);
          }}
        >
          Default look
        </button>
      )}
      <ColorField key={`text-${version}`} label={label("Text color", "text")} value={style?.text} onChange={(value) => set("text", value)} />
      <ColorField key={`background-${version}`} label={label("Background color", "background")} value={style?.background} onChange={(value) => set("background", value)} />
      <fieldset className="layout-style-choice">
        <legend>{label("Border", "border")}</legend>
        <button type="button" aria-pressed={style?.border === "none"} onClick={() => set("border", style?.border === "none" ? undefined : "none")}>
          No border
        </button>
      </fieldset>
      {style?.border !== "none" && (
        <ColorField key={`border-${version}`} label={label("Border color", "border")} value={style?.border} onChange={(value) => set("border", value)} />
      )}
      {options.includes("accent") && (
        <ColorField key={`accent-${version}`} label={label("Accent stripe", "accent")} value={style?.accent} onChange={(value) => set("accent", value)} />
      )}
      <SizePick
        label={label("Corners", "radius", "radiusPx")}
        value={style?.radius}
        options={radiusOptions}
        names={{ none: "Square", small: "Small", large: "Large" }}
        selected={style?.radiusPx === undefined}
        onChange={(value) => patch({ radius: value, radiusPx: undefined })}
        exact={{
          value: style?.radiusPx ?? (style?.radius ? presetPx.radius[style.radius] : spacing.radius),
          max: SPACING_MAX.radius,
          onChange: (px) => patch({ radiusPx: px, radius: undefined }),
        }}
      />
      {options.includes("shadow") && (
        <SizePick label={label("Shadow", "shadow")} value={style?.shadow} options={shadowOptions} names={{ none: "None", small: "Small", large: "Large" }} onChange={(value) => set("shadow", value)} />
      )}
      {showSpacing && <SpacingField key={`spacing-${version}`} style={style} set={patch} defaults={spacing} />}
      {options.includes("titleSize") && (
        <>
          <SizePick
            label={label("Title size", "titleSize")}
            value={style?.titleSize}
            names={{ small: "Small", normal: "Normal", large: "Large" }}
            onChange={(value) => set("titleSize", value)}
          />
        </>
      )}
      <p className="layout-style-preview" style={{ color: style?.text ?? DEFAULT_TEXT, background: style?.background ?? DEFAULT_BACKGROUND }}>
        Sample text
      </p>
      {!ok && (
        <p role="alert" className="live-copy-error">
          {contrastMessage(ratio)}
        </p>
      )}
    </div>
  );
}

export { styleClass, styleVars } from "./layout-style-view";
