import { useEffect, useState } from "react";
import {
  fieldRecordTypeLabels,
  fieldRecordTypes,
  recordTypeFields,
  type FieldAvailability,
  type FieldRecordType,
} from "../../../shared/field-availability";
import { fieldRegistry } from "../../../shared/fields";
import { Block, PageGrid } from "../../app/live-edit/page-grid";
import { LabelT, T } from "../../app/copy";
import { usePermissions } from "../../app/permissions";
import { useResource } from "../../app/useResource";
import { Button, ErrorText, LoadingSkeleton, PageHeader, Section } from "../../components/shared";
import { RoundCheck } from "../../components/ui/round-check";
import { fieldAvailabilityApi } from "../../services/field-availability";

// Settings › Fields (FLOW-387, Admin only): a table per record type (Event, which
// covers the former lead fields too, and Client) with an Available toggle per
// field. An unavailable field isn't offered in live edit's pickers and doesn't
// show in that type's field boxes, tables and cards, or have an Edit input; its
// stored data is kept. Required fields stay available. Changes are a draft until
// Save; the save is audit-logged and applies for everyone.
export function FieldsSettingsPage() {
  const { actor } = usePermissions();
  const stored = useResource(["settings", "fields"], fieldAvailabilityApi.get);
  const [draft, setDraft] = useState<FieldAvailability | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (stored.data && draft === null) setDraft(stored.data);
  }, [stored.data, draft]);
  if (actor?.role !== "admin")
    return <p role="alert"><T id="settings-fields.page.no-access">Only an Admin can choose which fields are available.</T></p>;
  const toggle = (type: FieldRecordType, key: string, available: boolean) => {
    setSaved(false);
    setDraft((current) => {
      if (!current) return current;
      const list = current[type].filter((each) => each !== key);
      return { ...current, [type]: available ? list : [...list, key].sort() };
    });
  };
  const dirty = Boolean(draft && stored.data && JSON.stringify(draft) !== JSON.stringify(stored.data));
  const save = async () => {
    if (!draft) return;
    setSaving(true);
    setError("");
    try {
      const next = await fieldAvailabilityApi.save(draft);
      setDraft(next);
      stored.reload();
      setSaved(true);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <PageHeader pageKey="settings.fields"
        title={<T id="settings-fields.page.title">Fields</T>}
        subtitle={<T id="settings-fields.page.subtitle">Choose which fields each record type offers in layouts, tables, cards and Edit mode. Stored values are kept.</T>}
      />
      <ErrorText message={stored.error || error} />
      <PageGrid pageKey="settings.fields" blockIds={["fields-event", "fields-client"]}>
        {fieldRecordTypes.map((type) => (
          <Block key={type} id={`fields-${type}`} name={`${fieldRecordTypeLabels[type]} fields`} h={20}>
            <Section title={<LabelT id="labels.field-record-type" value={type}>{fieldRecordTypeLabels[type]}</LabelT>}>
              {!draft ? <LoadingSkeleton /> : (
                <div className="table-card"><div className="table-scroll"><table aria-label={`${fieldRecordTypeLabels[type]} fields`}>
                  <thead><tr>
                    <th><T id="settings-fields.table.column.field">Field</T></th>
                    <th><T id="settings-fields.table.column.available">Available</T></th>
                  </tr></thead>
                  <tbody>
                    {recordTypeFields(type, fieldRegistry).map((field) => {
                      const available = !draft[type].includes(field.key);
                      return (
                        <tr key={field.key}>
                          <td>{field.label}</td>
                          <td>
                            <label className="task-check">
                              <RoundCheck
                                checked={available}
                                disabled={Boolean(field.required)}
                                aria-label={`${field.label} available`}
                                onChange={(event) => toggle(type, field.key, event.target.checked)}
                              />
                              {field.required && <small className="muted"><T id="settings-fields.table.required">Required: always available</T></small>}
                            </label>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table></div></div>
              )}
            </Section>
          </Block>
        ))}
      </PageGrid>
      <div className="form-actions">
        {saved && !dirty && <span role="status"><T id="settings-fields.page.saved">Saved.</T></span>}
        <Button variant="outline" disabled={!dirty || saving} onClick={() => { setDraft(stored.data ?? null); setError(""); }}>
          <T id="settings-fields.page.discard">Discard</T>
        </Button>
        <Button disabled={!dirty || saving} onClick={() => void save()}>
          <T id="settings-fields.page.save">Save</T>
        </Button>
      </div>
    </>
  );
}
