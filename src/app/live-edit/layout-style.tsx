import { useState } from "react";
import {
  borderStyleOptions,
  contrastRatio,
  DEFAULT_BACKGROUND,
  DEFAULT_TEXT,
  MIN_CONTRAST,
  paddingOptions,
  presetPx,
  radiusOptions,
  shadowOptions,
  SPACING_MAX,
  styleContrastOk,
  titleSizeOptions,
  type BlockStyle,
  type Sides,
} from "../../../shared/layout";
import { Dropdown } from "../../components/ui/Dropdown";
import { RoundCheck } from "../../components/ui/round-check";
import { buttonContrastOk, DEFAULT_BUTTON_FILL, DEFAULT_BUTTON_TEXT } from "../../../shared/contrast";
import { ColorPalette } from "./color-palette";

// The look of a block, box, heading or button: text and background colors (FLOW-253), border,
// corners, padding, title bar, accent stripe and presets (FLOW-278). Colors:
// the shared ColorPalette (FLOW-456: Flowbase colors, Your colors, a hex input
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

export function Choice<V extends string>({
  label,
  value,
  options,
  names,
  onChange,
  selected = true,
}: {
  label: string;
  value: V | undefined;
  options: readonly V[];
  names: Record<V, string>;
  onChange: (value: V | undefined) => void;
  // False while a custom value overrides the choice (FLOW-430).
  selected?: boolean;
}) {
  return (
    <fieldset className="layout-style-choice">
      <legend>{label}</legend>
      {options.map((option) => (
        <button
          type="button"
          key={option}
          aria-pressed={selected && value === option}
          onClick={() => onChange(selected && value === option ? undefined : option)}
        >
          {names[option]}
        </button>
      ))}
    </fieldset>
  );
}

// Spacing (FLOW-430, option D): the padding presets as chips plus "Custom…",
// which opens px sliders for padding, margin, border and corners; "Edit sides"
// sets each side on its own. Opening Custom starts from the current look's px
// so nothing jumps; picking a preset chip again drops the custom values.
export type SpacingDefaults = { padding: Sides; radius: number };
export const blockSpacing: SpacingDefaults = { padding: { top: 20, right: 20, bottom: 20, left: 20 }, radius: 10 };
// A heading, button or filter (FLOW-432): no spacing of its own.
export const inlineSpacing: SpacingDefaults = { padding: { top: 0, right: 0, bottom: 0, left: 0 }, radius: 0 };
export const boxSpacing: SpacingDefaults = { padding: { top: 4, right: 6, bottom: 4, left: 6 }, radius: 6 };
const all = (px: number): Sides => ({ top: px, right: px, bottom: px, left: px });
const sideNames = ["top", "right", "bottom", "left"] as const;
const customKeys = ["paddingPx", "margin", "borderWidth", "borderStyle", "radiusPx"] as const;
export const hasCustomSpacing = (style: BlockStyle | undefined) => customKeys.some((key) => style?.[key] !== undefined);

function PxSlider({ label, value, max, onChange }: { label: string; value: number; max: number; onChange: (px: number) => void }) {
  const clamp = (px: number) => Math.min(max, Math.max(0, Math.round(Number.isFinite(px) ? px : 0)));
  return (
    <div className="layout-px-row">
      <span>{label}</span>
      <input type="range" min={0} max={max} value={value} aria-label={`${label} slider`} onChange={(event) => onChange(clamp(Number(event.target.value)))} />
      <input type="number" min={0} max={max} value={value} aria-label={`${label} px`} onChange={(event) => onChange(clamp(Number(event.target.value)))} />
    </div>
  );
}

function SidesControl({ label, value, max, perSide, onChange }: { label: string; value: Sides; max: number; perSide: boolean; onChange: (value: Sides) => void }) {
  if (!perSide) return <PxSlider label={label} value={value.top} max={max} onChange={(px) => onChange(all(px))} />;
  return (
    <div className="layout-px-sides" role="group" aria-label={label}>
      <span className="layout-px-sides-label">{label}</span>
      {sideNames.map((side) => (
        <PxSlider key={side} label={`${label} ${side}`} value={value[side]} max={max} onChange={(px) => onChange({ ...value, [side]: px })} />
      ))}
    </div>
  );
}

export function SpacingControl({
  style,
  set,
  defaults = blockSpacing,
}: {
  style: BlockStyle | undefined;
  set: (patch: Partial<BlockStyle>) => void;
  defaults?: SpacingDefaults;
}) {
  const [open, setOpen] = useState(() => hasCustomSpacing(style));
  const [perSide, setPerSide] = useState(false);
  const padding = style?.paddingPx ?? (style?.padding ? all(presetPx.padding[style.padding]) : defaults.padding);
  const radius = style?.radiusPx ?? (style?.radius ? presetPx.radius[style.radius] : defaults.radius);
  const margin = style?.margin ?? all(0);
  const borderWidth = style?.borderWidth ?? all(style?.border === "none" ? 0 : 1);
  const openCustom = () => {
    // Start from what the cell looks like now (AC3: nothing moves).
    set({ paddingPx: padding, radiusPx: radius, padding: undefined, radius: undefined });
    setOpen(true);
  };
  return (
    <fieldset className="layout-style-choice layout-spacing">
      <legend>Spacing</legend>
      {paddingOptions.map((option) => (
        <button
          type="button"
          key={option}
          aria-pressed={!open && style?.padding === option}
          onClick={() => {
            const same = !open && style?.padding === option;
            set({ padding: same ? undefined : option, paddingPx: undefined, margin: undefined, borderWidth: undefined, borderStyle: undefined, radiusPx: undefined });
            setOpen(false);
          }}
        >
          {{ compact: "Compact", normal: "Normal", roomy: "Roomy" }[option]}
        </button>
      ))}
      <button type="button" aria-pressed={open} aria-expanded={open} onClick={() => (open ? setOpen(false) : openCustom())}>
        Custom…
      </button>
      {open && (
        <div className="layout-px-panel">
          <SidesControl label="Padding" value={padding} max={SPACING_MAX.padding} perSide={perSide} onChange={(value) => set({ paddingPx: value, padding: undefined })} />
          <SidesControl label="Margin" value={margin} max={SPACING_MAX.margin} perSide={perSide} onChange={(value) => set({ margin: value })} />
          <SidesControl label="Border" value={borderWidth} max={SPACING_MAX.border} perSide={perSide} onChange={(value) => set({ borderWidth: value })} />
          <div className="layout-px-row">
            <span>Border style</span>
            <Dropdown
              aria-label="Border style"
              value={style?.borderStyle ?? "solid"}
              options={borderStyleOptions.map((option) => ({ value: option, label: { solid: "Solid", dashed: "Dashed", none: "None" }[option] }))}
              onValueChange={(value) => set({ borderStyle: value as BlockStyle["borderStyle"], borderWidth: borderWidth })}
            />
          </div>
          <PxSlider label="Radius" value={radius} max={SPACING_MAX.radius} onChange={(px) => set({ radiusPx: px, radius: undefined })} />
          <button type="button" className="layout-px-sides-toggle" aria-expanded={perSide} onClick={() => setPerSide(!perSide)}>
            {perSide ? "All sides together" : "Edit sides ›"}
          </button>
        </div>
      )}
    </fieldset>
  );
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
export type StyleKind = "card" | "box" | "inline" | "button";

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
      <ColorPalette key={`fill-${version}`} label="Button fill" value={style?.buttonFill} onChange={(value) => set({ buttonFill: value })} />
      <ColorPalette key={`words-${version}`} label="Button text" value={style?.buttonText} onChange={(value) => set({ buttonText: value })} />
      <ColorPalette key={`border-${version}`} label="Button border" value={style?.buttonBorder} onChange={(value) => set({ buttonBorder: value })} />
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
}: {
  style: BlockStyle | undefined;
  onChange: (style: BlockStyle | undefined) => void;
  kind?: StyleKind;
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
  const spacing = kind === "box" ? boxSpacing : kind === "card" ? blockSpacing : inlineSpacing;
  const buttonValues = (from: BlockStyle | undefined) =>
    from ? { buttonFill: from.buttonFill, buttonText: from.buttonText, buttonBorder: from.buttonBorder } : {};
  return (
    <div className="layout-style-panel" onClick={(event) => event.stopPropagation()}>
      {mixed && mixed.size > 0 && (
        <p className="muted layout-inspector-hint layout-mixed">{`Mixed: ${[...new Set([...mixed].map((key) => styleOptionNames[key] ?? key))].join(", ")} differ between the selected elements. A change you make here applies to all of them.`}</p>
      )}
      {kind === "button" && <ButtonColors style={style} onChange={onChange} />}
      {kind === "button" && <h4 className="layout-inspector-subhead">Around the button</h4>}
      {(kind === "card" || kind === "box") && (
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
      {(kind === "inline" || kind === "button") && (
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
      <ColorPalette key={`text-${version}`} label={label("Text color", "text")} value={style?.text} onChange={(value) => set("text", value)} />
      <ColorPalette key={`background-${version}`} label={label("Background color", "background")} value={style?.background} onChange={(value) => set("background", value)} />
      <fieldset className="layout-style-choice">
        <legend>{label("Border", "border")}</legend>
        <button type="button" aria-pressed={style?.border === "none"} onClick={() => set("border", style?.border === "none" ? undefined : "none")}>
          No border
        </button>
      </fieldset>
      {style?.border !== "none" && (
        <ColorPalette key={`border-${version}`} label={label("Border color", "border")} value={style?.border} onChange={(value) => set("border", value)} />
      )}
      {kind !== "button" && (
        <ColorPalette key={`accent-${version}`} label={label("Accent stripe", "accent")} value={style?.accent} onChange={(value) => set("accent", value)} />
      )}
      <Choice
        label={label("Corners", "radius", "radiusPx")}
        value={style?.radius}
        options={radiusOptions}
        names={{ none: "Square", small: "Small", large: "Large" }}
        selected={style?.radiusPx === undefined}
        onChange={(value) => patch({ radius: value, radiusPx: undefined })}
      />
      {(kind === "card" || kind === "box") && (
        <Choice label={label("Shadow", "shadow")} value={style?.shadow} options={shadowOptions} names={{ none: "None", small: "Small", large: "Large" }} onChange={(value) => set("shadow", value)} />
      )}
      <SpacingControl key={`spacing-${version}`} style={style} set={patch} defaults={spacing} />
      {kind === "card" && (
        <>
          <Choice
            label={label("Title size", "titleSize")}
            value={style?.titleSize}
            options={titleSizeOptions}
            names={{ small: "Small", normal: "Normal", large: "Large" }}
            onChange={(value) => set("titleSize", value)}
          />
          <label className="layout-visible-to">
            <RoundCheck
              checked={Boolean(style?.titleHidden)}
              onChange={(event) => set("titleHidden", event.target.checked || undefined)}
            />{" "}
            Hide title bar
          </label>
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
