import type { ReactNode } from "react";
import { canReadField, fieldRegistry, type SourceKey } from "../../../shared/fields";
import { glanceFields, MAX_GLANCE_FIELDS } from "../../../shared/glance";
import { usePermissions } from "../permissions";
import { T } from "../copy";
import { FieldLabel, FieldValue } from "../../components/layout-fields";
import { usePageLayoutContext, type PageLayout } from "./layout-context";
import "./glance.css";
import { RoundCheck } from "../../components/ui/round-check";
import { fieldAvailable } from "../../../shared/field-availability";

export function AtAGlance({ source, row, values = {}, sublines = {} }: {
  source: SourceKey; row: Record<string, unknown>;
  values?: Record<string, ReactNode>; sublines?: Record<string, ReactNode>;
}) {
  const layout = usePageLayoutContext();
  const { actor } = usePermissions();
  const fields = glanceFields(source, layout?.doc?.glance)
    .filter((field) => actor && canReadField(actor, source, field));
  return <GlanceTiles tiles={fields.map((field) => ({
    key: field,
    label: source === "events" && field === "date" ? <T id="glance.when">When</T> : <FieldLabel source={source} field={field} />,
    value: values[field] ?? <FieldValue source={source} field={field} row={row} />,
    subline: sublines[field],
  }))} />;
}

// The tiles themselves, also for a page with no record source (the BEO page,
// FLOW-612), which shows a fixed set.
export type GlanceTile = { key: string; label: ReactNode; value: ReactNode; subline?: ReactNode };
export function GlanceTiles({ tiles }: { tiles: readonly GlanceTile[] }) {
  return <section className="at-a-glance" aria-label="At a glance">
    <h2 className="sr-only"><T id="glance.title">At a glance</T></h2>
    <div className="glance-tiles">
      {tiles.map((tile) => <div className="glance-tile" key={tile.key} data-glance={tile.key}>
        {/* FLOW-599: the shared label and value looks; a status is its bubble (FLOW-597). */}
        <small className="field-label">{tile.label}</small>
        <strong className="field-value">{tile.value}</strong>
        {tile.subline && <span>{tile.subline}</span>}
      </div>)}
    </div>
  </section>;
}

export function GlanceContent({ layout }: { layout: PageLayout }) {
  const source = layout.record?.source;
  if (!source) return null;
  const chosen = glanceFields(source, layout.doc?.glance);
  const set = (fields: readonly string[]) => layout.update((doc) => ({ ...doc, glance: [...fields] }));
  const options = fieldRegistry[source].fields.filter((field) => fieldAvailable(source, field.key));
  const move = (index: number, direction: number) => {
    const fields = [...chosen];
    [fields[index], fields[index + direction]] = [fields[index + direction], fields[index]];
    set(fields);
  };
  return <div className="glance-content">
    <p aria-live="polite">{chosen.length} of {MAX_GLANCE_FIELDS}</p>
    <ol>{chosen.map((field, index) => <li key={field}>
      <span>{options.find((option) => option.key === field)?.label ?? field}</span>
      <button type="button" aria-label={`Move ${field} up`} disabled={index === 0} onClick={() => move(index, -1)}>↑</button>
      <button type="button" aria-label={`Move ${field} down`} disabled={index === chosen.length - 1} onClick={() => move(index, 1)}>↓</button>
      <button type="button" aria-label={`Remove ${field}`} onClick={() => set(chosen.filter((item) => item !== field))}>Remove</button>
    </li>)}</ol>
    <fieldset><legend>Fields</legend>{options.map((field) => <label key={field.key}>
      <RoundCheck checked={chosen.includes(field.key)}
        disabled={!chosen.includes(field.key) && chosen.length >= MAX_GLANCE_FIELDS}
        onChange={() => set(!chosen.includes(field.key) ? [...chosen, field.key] : chosen.filter((item) => item !== field.key))} />
      {field.label}
    </label>)}</fieldset>
  </div>;
}
