import { Link } from "react-router-dom";
import { Block, PageGrid } from "../../../app/live-edit/page-grid";
import { EmptyState, Section } from "../../../components/shared";
import { useResource } from "../../../app/useResource";
import { useBusinessSettings, settingsApi } from "../../../services/settings";
import { dateTimeLabel } from "../../inventory/inventory-labels";
import { T } from "../../../app/copy";

export function HistoryTab() {
  return <PageGrid pageKey="settings.history">
    <Block id="history" name="History" h={12}><SettingsHistory /></Block>
    <Block id="deleted-records" name="Deleted records" h={5}>
      <Section title={<T id="settings.settings-page.deleted-records">Deleted records</T>} collapsible>
        <p className="settings-links"><Link to="/settings/archived"><T id="settings.settings-page.archived">Archived: restore deleted records</T></Link></p>
      </Section>
    </Block>
  </PageGrid>;
}

const describe = (value: unknown): string =>
  value === null || value === undefined || value === ""
    ? "—"
    : Array.isArray(value)
      ? value.length
        ? value.map(describe).join(", ")
        : "—"
      : typeof value === "object"
        ? JSON.stringify(value)
        : String(value);

function SettingsHistory() {
  const settings = useBusinessSettings();
  // Reloads after each change, which republishes the settings.
  const history = useResource(
    ["settings-history", settings],
    () => settingsApi.history(),
    // Refetched after each save; the previous entries stay until it arrives.
    { keepPrevious: true },
  );
  return (
    <Section title={<T id="settings.settings-history.recent-changes">Recent changes</T>} collapsible>
      {history.error && <p role="alert"><T id="settings.settings-history.unable-to-load-the-change">Unable to load the change history.</T></p>}
      {history.data?.length === 0 && (
        <EmptyState
          title={<T id="settings.settings-history.no-changes-yet">No changes yet</T>}
          description={<T id="settings.settings-history.changes-to-settings-and-lists">Changes to settings and lists show here.</T>}
        />
      )}
      <ul className="settings-history">
        {history.data?.map((entry) => (
          <li key={entry.id}>
            <strong>{entry.subject}</strong> · {entry.action} ·{" "}
            {entry.actorName ?? <T id="settings.settings-history.system">System</T>} · {dateTimeLabel(entry.at)}
            {entry.action !== "archive" && entry.action !== "restore" && (
              <ul>
                {Object.entries(entry.changes)
                  .filter(([field]) => field !== "key")
                  .map(([field, change]) => (
                    <li key={field}>
                      {field}: {describe(change.before)} →{" "}
                      {describe(change.after)}
                    </li>
                  ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}
