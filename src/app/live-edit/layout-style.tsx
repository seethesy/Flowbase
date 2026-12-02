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
  SPACING_MAX,
  styleContrastOk,
  titleSizeOptions,
  type BlockStyle,
  type Sides,
} from "../../../shared/layout";
import { Button } from "../../components/ui/button";
import { Dropdown } from "../../components/ui/Dropdown";
import { RoundCheck } from "../../components/ui/round-check";
import { activeRoleKeys } from "../../../shared/access";
import { roleLabel } from "../../services/users";
import { FloatingPopover } from "./floating-popover";

// The look of a block or box: text and background colors (FLOW-253), border,
// corners, padding, title bar, accent stripe and presets (FLOW-278). Colors: a swatch palette of
// Flowbase tokens and the eight pipeline colors (FLOW-251), a custom hex, and
// Default. Text color reaches headings, labels, values and free text; links,
// status pills and buttons keep their own colors (see .layout-styled in
// globals.css). Edit chrome, so its wording isn't wrapped in <T>.

export const swatches: { name: string; hex: string }[] = [
  { name: "Text", hex: "#202c27" },
  { name: "Muted", hex: "#64746b" },
  { name: "Primary", hex: "#327459" },
  { name: "Success", hex: "#166534" },
  { name: "Warning", hex: "#92400e" },
  { name: "Error", hex: "#b91c1c" },
  { name: "Info", hex: "#1d4ed8" },
  { name: "White", hex: "#ffffff" },
  { name: "Soft green", hex: "#edf3ee" },
  { name: "Inquiry", hex: "#e8e7e7" },
  { name: "Pitching", hex: "#f8d5cc" },
  { name: "P Creation", hex: "#c9d9df" },
  { name: "P Sent", hex: "#d9d3fb" },
  { name: "Negotiation", hex: "#fbe4a7" },
  { name: "Closing", hex: "#f7d0c9" },
  { name: "Closed", hex: "#a1261d" },
  { name: "Lost", hex: "#3f3f3f" },
];

// Named looks (FLOW-278): each sets the whole style; Default clears it.
export const stylePresets: { name: string; style: BlockStyle }[] = [
  { name: "Plain", style: { border: "none", padding: "compact", radius: "none" } },
  { name: "Card", style: { border: "#d6ddd8", radius: "large", padding: "normal" } },
  { name: "Highlight", style: { background: "#edf3ee", accent: "#327459", radius: "large", padding: "roomy" } },
  { name: "Warning", style: { text: "#92400e", background: "#fef3c7", accent: "#b45309", border: "#f59e0b", radius: "small" } },
];

// Drops undefined options; no option left means the default look.
export function cleanStyle(style: BlockStyle): BlockStyle | undefined {
  const next = Object.fromEntries(Object.entries(style).filter(([, value]) => value !== undefined && value !== false)) as BlockStyle;
  return Object.keys(next).length ? next : undefined;
}

function Choice<V extends string>({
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

function ColorControl({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
}) {
  const [draft, setDraft] = useState(value ?? "");
  const valid = /^#[0-9a-fA-F]{6}$/.test(draft);
  return (
    <fieldset className="layout-color">
      <legend>{label}</legend>
      <div className="layout-swatches">
        {swatches.map((swatch) => (
          <button
            type="button"
            key={swatch.hex}
            className="layout-swatch"
            style={{ background: swatch.hex }}
            aria-label={`${label}: ${swatch.name}`}
            aria-pressed={value === swatch.hex}
            title={swatch.name}
            onClick={() => {
              setDraft(swatch.hex);
              onChange(swatch.hex);
            }}
          />
        ))}
      </div>
      <div className="layout-color-row">
        <input
          aria-label={`${label} hex`}
          value={draft}
          maxLength={7}
          placeholder="#rrggbb"
          aria-invalid={draft !== "" && !valid ? true : undefined}
          onChange={(event) => {
            setDraft(event.target.value);
            if (/^#[0-9a-fA-F]{6}$/.test(event.target.value)) onChange(event.target.value.toLowerCase());
          }}
        />
        <Button
          variant="ghost"
          onClick={() => {
            setDraft("");
            onChange(undefined);
          }}
        >
          Default
        </Button>
      </div>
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

export function StylePopover({
  style,
  onChange,
  visibleTo,
  onVisibleToChange,
  onClose,
  spacing = blockSpacing,
  title = true,
}: {
  style: BlockStyle | undefined;
  // The look a cell has with no spacing set, for Custom…'s starting values.
  spacing?: SpacingDefaults;
  // Title bar options (card blocks); off for a box, a heading or a button.
  title?: boolean;
  onChange: (style: BlockStyle | undefined) => void;
  // Dashboard and custom cards only (FLOW-269): the roles the card is shown to;
  // undefined means every role.
  visibleTo?: string[];
  onVisibleToChange?: (visibleTo: string[] | undefined) => void;
  onClose: () => void;
}) {
  // Bumped by a preset or Default, so the hex inputs show the new colors.
  const [version, setVersion] = useState(0);
  const set = <K extends keyof BlockStyle>(key: K, value: BlockStyle[K] | undefined) =>
    onChange(cleanStyle({ ...style, [key]: value }));
  const patch = (values: Partial<BlockStyle>) => onChange(cleanStyle({ ...style, ...values }));
  const ok = styleContrastOk(style);
  const ratio = contrastRatio(style?.text ?? DEFAULT_TEXT, style?.background ?? DEFAULT_BACKGROUND);
  return (
    // Drawn above the page, in its block's top-right corner (FLOW-423).
    <FloatingPopover className="layout-style-popover" label="Style" place="top-right" onClose={onClose} onClick={(event) => event.stopPropagation()}>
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
      <ColorControl key={`text-${version}`} label="Text color" value={style?.text} onChange={(value) => set("text", value)} />
      <ColorControl key={`background-${version}`} label="Background color" value={style?.background} onChange={(value) => set("background", value)} />
      <fieldset className="layout-style-choice">
        <legend>Border</legend>
        <button type="button" aria-pressed={style?.border === "none"} onClick={() => set("border", style?.border === "none" ? undefined : "none")}>
          No border
        </button>
      </fieldset>
      {style?.border !== "none" && (
        <ColorControl key={`border-${version}`} label="Border color" value={style?.border} onChange={(value) => set("border", value)} />
      )}
      <ColorControl key={`accent-${version}`} label="Accent stripe" value={style?.accent} onChange={(value) => set("accent", value)} />
      <Choice
        label="Corners"
        value={style?.radius}
        options={radiusOptions}
        names={{ none: "Square", small: "Small", large: "Large" }}
        selected={style?.radiusPx === undefined}
        onChange={(value) => patch({ radius: value, radiusPx: undefined })}
      />
      <SpacingControl key={`spacing-${version}`} style={style} set={patch} defaults={spacing} />
      {title && (
        <>
          <Choice
            label="Title size"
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
          {`These colors are hard to read (${ratio.toFixed(1)}:1; needs ${MIN_CONTRAST}:1). Pick colors further apart to save.`}
        </p>
      )}
      {onVisibleToChange && (
        <fieldset className="layout-color">
          <legend>Visible to</legend>
          {activeRoleKeys().map((role) => {
            const shown = !visibleTo || visibleTo.includes(role);
            return (
              <label key={role} className="layout-visible-to">
                <RoundCheck
                  checked={shown}
                  onChange={(event) => {
                    const current = visibleTo ?? activeRoleKeys();
                    const next = event.target.checked
                      ? activeRoleKeys().filter((r) => r === role || current.includes(r))
                      : current.filter((r) => r !== role);
                    // Every role again is the same as no limit.
                    onVisibleToChange(next.length === activeRoleKeys().length ? undefined : next);
                  }}
                />{" "}
                {roleLabel(role)}
              </label>
            );
          })}
        </fieldset>
      )}
      <div className="form-actions">
        <Button variant="outline" onClick={onClose}>
          Done
        </Button>
      </div>
    </FloatingPopover>
  );
}

export { styleClass, styleVars } from "./layout-style-view";
