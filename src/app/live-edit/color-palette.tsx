import { ColorSpectrum } from "./color-spectrum";
import { useId, useState } from "react";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import {
  addCustomColor,
  flowbaseColors,
  isHexColor,
  PALETTE_VERSION,
  swatchLabel,
  type PaletteColor,
  type PaletteDoc,
} from "../../../shared/layout-palette";
import { Button } from "../../components/ui/button";
import { useLiveEdit } from "../copy";
import { cleanDefaults, type PageDefaults } from "../../../shared/page-defaults";
import { PALETTE_QUERY_KEY, paletteApi } from "./app-defaults";

// The color palette every live-edit color control shows (FLOW-456): the
// Flowbase colors in a fixed order, then "Your colors", the Admin's saved
// colors shared by all Admins (added with "+ Add color (hex)", removed with ✕,
// up to 24), then a hex input and Default. Changes to Your colors are staged
// and saved with the live-edit Save. Edit chrome, so its wording isn't wrapped in <T>.

export { PALETTE_QUERY_KEY, paletteApi } from "./app-defaults";

// Saves Your colors and the app defaults (FLOW-593) with the live-edit Save;
// what isn't staged keeps its saved value.
export async function savePalette(client: QueryClient, colors: string[] | null, pageDefaults?: PageDefaults | null) {
  const saved = client.getQueryData<{ palette: PaletteDoc | null }>(PALETTE_QUERY_KEY)?.palette ?? (await paletteApi.get()).palette;
  const defaults = pageDefaults === undefined || pageDefaults === null ? saved?.pageDefaults : cleanDefaults(pageDefaults);
  const doc: PaletteDoc = { version: PALETTE_VERSION, colors: colors ?? saved?.colors ?? [], ...(defaults && { pageDefaults: defaults }) };
  client.setQueryData(PALETTE_QUERY_KEY, await paletteApi.save(doc));
}

// Your colors as the controls show them: staged changes, else the saved ones.
export function useCustomColors() {
  const live = useLiveEdit();
  const query = useQuery({ queryKey: PALETTE_QUERY_KEY, queryFn: paletteApi.get, staleTime: 5 * 60_000 });
  const saved = query.data?.palette?.colors ?? [];
  const colors = live.palettePending ?? saved;
  const stage = (next: string[]) =>
    live.stagePalette(next.length === saved.length && next.every((color, index) => color === saved[index]) ? null : next);
  return { colors, stage };
}

function Swatch({ label, color, selected, onPick }: { label: string; color: PaletteColor; selected: boolean; onPick: () => void }) {
  const name = swatchLabel(color);
  return <button type="button" className="layout-swatch" style={{ background: color.hex }} aria-label={`${label}: ${name}`} aria-pressed={selected} title={name} onClick={onPick} />;
}

type ColorProps = { label: string; value: string | undefined; onChange: (value: string | undefined) => void };
export function ColorField(props: ColorProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return <fieldset className="layout-color layout-color-field" onKeyDown={(event) => {
    if (event.key === "Escape" && open) { event.preventDefault(); event.stopPropagation(); setOpen(false); event.currentTarget.querySelector<HTMLButtonElement>("button")?.focus(); }
  }}>
    <legend>{props.label}</legend>
    <button type="button" className="layout-swatch" aria-label={`Pick ${props.label.toLowerCase()}`} aria-expanded={open} aria-controls={id}
      style={{ background: props.value ?? "transparent" }} onClick={() => setOpen(!open)} />
    {open && <div id={id} role="group" aria-label={`${props.label} picker`}><ColorPalette {...props} /></div>}
  </fieldset>;
}

// Kept as an expanded palette for consumers which explicitly request one.
export function ColorPalette({ label, value, onChange }: ColorProps) {
  const custom = useCustomColors();
  const [draft, setDraft] = useState(value ?? "");
  const [adding, setAdding] = useState(false);
  const [newColor, setNewColor] = useState("");
  const [addError, setAddError] = useState("");
  const pick = (hex: string | undefined) => { setDraft(hex ?? ""); onChange(hex); };
  const add = () => {
    const result = addCustomColor(custom.colors, newColor);
    if ("error" in result) { setAddError(result.error); return; }
    custom.stage(result.colors);
    setNewColor("");
    setAddError("");
    setAdding(false);
  };
  return (
    <fieldset className="layout-color">
      <legend>{label}</legend>
      <ColorSpectrum label={label} value={value} onChange={pick} />
      <div className="layout-swatches" role="group" aria-label={`${label}: Flowbase colors`}>
        {flowbaseColors.map((color) => <Swatch key={color.hex} label={label} color={color} selected={value === color.hex} onPick={() => pick(color.hex)} />)}
      </div>
      <div className="layout-palette-custom" role="group" aria-label={`${label}: Your colors`}>
        <span className="layout-palette-heading">Your colors</span>
        <div className="layout-swatches">
          {custom.colors.map((hex) => (
            <span key={hex} className="layout-swatch-custom">
              <Swatch label={label} color={{ name: "Your color", hex }} selected={value === hex} onPick={() => pick(hex)} />
              <button type="button" className="layout-swatch-remove" aria-label={`Remove ${hex} from Your colors`} title={`Remove ${hex}`} onClick={() => custom.stage(custom.colors.filter((color) => color !== hex))}>✕</button>
            </span>
          ))}
        </div>
        {adding ? (
          <div className="layout-color-row">
            <input aria-label={`${label}: new color hex`} value={newColor} maxLength={7} placeholder="#0f766e" autoFocus onChange={(event) => setNewColor(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); add(); } }} />
            <Button variant="outline" onClick={add}>Add</Button>
            <Button variant="ghost" onClick={() => { setAdding(false); setAddError(""); }}>Cancel</Button>
          </div>
        ) : <button type="button" className="layout-palette-add" onClick={() => setAdding(true)}>+ Add color (hex)</button>}
        {addError && <p role="alert" className="live-copy-error">{addError}</p>}
      </div>
      <div className="layout-color-row">
        <input aria-label={`${label} hex`} value={draft} maxLength={7} placeholder="#rrggbb" aria-invalid={draft !== "" && !isHexColor(draft) ? true : undefined}
          onChange={(event) => { setDraft(event.target.value); if (isHexColor(event.target.value)) onChange(event.target.value.toLowerCase()); }} />
        <Button variant="ghost" onClick={() => pick(undefined)}>Default</Button>
      </div>
    </fieldset>
  );
}
