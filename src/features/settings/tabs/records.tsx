import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Dropdown } from "../../../components/ui/Dropdown";
import { Block, PageGrid } from "../../../app/live-edit/page-grid";
import { Button, FormField, Section } from "../../../components/shared";
import { usePermissions } from "../../../app/permissions";
import { listKeys, listLabels, type ListKey, type ListValue } from "../../../../shared/settings";
import { settingsApi, useBusinessSettings } from "../../../services/settings";
import { T, useCopy } from "../../../app/copy";
import { SaveMessages, useSaveState } from "./common";

export function RecordsTab() {
  const permissions = usePermissions();
  return <PageGrid pageKey="settings.records">
    <Block id="lists" name="Lists" h={20}><ListSettings /></Block>
    <Block id="records-links" name="Records" h={5}>
      <Section title={<T id="settings.records.links">Records</T>} collapsible>
        <div className="settings-links">
          <p><Link to="/settings/fields"><T id="settings.settings-page.fields">Fields</T></Link></p>
          <p><Link to="/settings/inventory-categories"><T id="settings.settings-page.inventory-categories">Inventory categories</T></Link></p>
          <p><Link to="/settings/locations"><T id="settings.settings-page.locations">Locations</T></Link></p>
          {permissions.can("imports.run") && <p><Link to="/settings/imports"><T id="settings.settings-page.imports">Imports</T></Link></p>}
        </div>
      </Section>
    </Block>
  </PageGrid>;
}

function ListSettings() {
  const newValuePlaceholder = useCopy("settings.list-settings.new-value.placeholder", "New value");
  const settings = useBusinessSettings();
  const [key, setKey] = useState<ListKey>("staff_position");
  const [label, setLabel] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; label: string } | null>(null);
  const save = useSaveState();
  const values = settings.lists[key] ?? [];
  const active = values.filter((value) => !value.archived);
  const archived = values.filter((value) => value.archived);
  const move = (value: ListValue, by: -1 | 1) => {
    const ids = active.map((item) => item.id);
    const from = ids.indexOf(value.id);
    const to = from + by;
    if (to < 0 || to >= ids.length) return;
    [ids[from], ids[to]] = [ids[to], ids[from]];
    void save.run(
      () => settingsApi.order(key, [...ids, ...archived.map((item) => item.id)]),
      "Order saved.",
    );
  };
  return (
    <Section title={<T id="settings.list-settings.lists">Lists</T>} collapsible>
      <p className="settings-hint">
        <T id="settings.list-settings.the-choices-offered-in-forms">{"The choices offered in forms. Archived values stay on records that already use them but can't be picked for new ones. Inventory locations are managed on "}</T><Link to="/settings/locations"><T id="settings.list-settings.inventory-locations">Locations</T></Link><T id="settings.list-settings.bar-categories-are-built-in">; bar categories are built in.</T>
      </p>
      <SaveMessages error={save.error} notice={save.notice} />
      <FormField label={<T id="settings.list-settings.list">List</T>}>
        <Dropdown
          value={key}
          onChange={(e) => {
            setKey(e.target.value as ListKey);
            setRenaming(null);
          }}
        >
          {listKeys.map((option) => (
            <option key={option} value={option}>
              {listLabels[option]}
            </option>
          ))}
        </Dropdown>
      </FormField>
      <ul className="settings-list" aria-label={listLabels[key]}>
        {active.map((value, index) => (
          <li key={value.id}>
            {renaming?.id === value.id ? (
              <form
                className="settings-inline"
                onSubmit={(e) => {
                  e.preventDefault();
                  void save
                    .run(() => settingsApi.renameValue(value.id, renaming.label), "Renamed.")
                    .then((ok) => ok && setRenaming(null));
                }}
              >
                <input
                  aria-label={`New name for ${value.label}`}
                  value={renaming.label}
                  maxLength={100}
                  autoFocus
                  onChange={(e) => setRenaming({ id: value.id, label: e.target.value })}
                />
                <Button type="submit" disabled={save.busy}>
                  <T id="settings.list-settings.save">Save</T>
                </Button>
                <Button type="button" variant="outline" onClick={() => setRenaming(null)}>
                  <T id="settings.list-settings.cancel">Cancel</T>
                </Button>
              </form>
            ) : (
              <>
                <span>{value.label}</span>
                <span className="settings-actions">
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label={`Move ${value.label} up`}
                    disabled={save.busy || index === 0}
                    onClick={() => move(value, -1)}
                  >
                    <ArrowUp size={14} />
                  </Button>
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label={`Move ${value.label} down`}
                    disabled={save.busy || index === active.length - 1}
                    onClick={() => move(value, 1)}
                  >
                    <ArrowDown size={14} />
                  </Button>
                  <Button
                    variant="outline"
                    disabled={save.busy}
                    onClick={() => setRenaming({ id: value.id, label: value.label })}
                  >
                    <T id="settings.list-settings.rename">Rename</T>
                  </Button>
                  <Button
                    variant="outline"
                    disabled={save.busy}
                    onClick={() =>
                      void save.run(
                        () => settingsApi.setArchived(value.id, true),
                        `${value.label} archived.`,
                      )
                    }
                  >
                    <T id="settings.list-settings.archive">Archive</T>
                  </Button>
                </span>
              </>
            )}
          </li>
        ))}
        {!active.length && <li className="settings-empty"><T id="settings.list-settings.no-values-yet">No values yet.</T></li>}
      </ul>
      <form
        className="settings-inline"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!label.trim()) return save.fail("Enter a value.");
          void save
            .run(() => settingsApi.addValue(key, label.trim()), `${label.trim()} added.`)
            .then((ok) => ok && setLabel(""));
        }}
      >
        <input
          aria-label={`Add to ${listLabels[key]}`}
          placeholder={newValuePlaceholder} data-copy-id="settings.list-settings.new-value.placeholder"
          value={label}
          maxLength={100}
          onChange={(e) => setLabel(e.target.value)}
        />
        <Button type="submit" disabled={save.busy}>
          <T id="settings.list-settings.add">Add</T>
        </Button>
      </form>
      {archived.length > 0 && (
        <details className="settings-archived">
          <summary><T id="settings.list-settings.archived" values={{ archivedCount: archived.length }}>{"Archived ({archivedCount})"}</T></summary>
          <ul className="settings-list">
            {archived.map((value) => (
              <li key={value.id}>
                <span>{value.label}</span>
                <Button
                  variant="outline"
                  disabled={save.busy}
                  onClick={() =>
                    void save.run(
                      () => settingsApi.setArchived(value.id, false),
                      `${value.label} restored.`,
                    )
                  }
                >
                  <T id="settings.list-settings.restore">Restore</T>
                </Button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </Section>
  );
}
