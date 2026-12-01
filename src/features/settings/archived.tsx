import { Block, PageGrid } from "../../app/live-edit/page-grid";
import { useState } from "react";
import { useResource } from "../../app/useResource";
import { usePermissions } from "../../app/permissions";
import { LabelT, T } from "../../app/copy";
import { Button, ConfirmationDialog, DateTimeCell, EmptyState, LoadingSkeleton, PageHeader, Section, ErrorText } from "../../components/shared";
import { deletableLabels, isPurgeable, type DeletedRecord } from "../../../shared/deletions";
import { utcToBusinessTime } from "../../../shared/time";
import { deletionsApi } from "../../services/deletions";
import { rolesApi } from "../../services/roles";
import { setRoles } from "../../../shared/access";

// FLOW-296: the day with the time beneath it.
const deletedOn = (iso: string) => {
  const at = utcToBusinessTime(new Date(iso));
  return <DateTimeCell date={at.date} time={at.time} />;
};

// Settings › Archived (FLOW-260): records deleted from a table, newest first. The
// Admin restores one here once its Undo toast has gone.
export function ArchivedPage() {
  const { can } = usePermissions();
  const deleted = useResource(["deletions"], deletionsApi.list);
  const roles = useResource(["roles"], rolesApi.list);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [purging, setPurging] = useState<DeletedRecord | null>(null);
  if (!can("settings.manage"))
    return <p role="alert"><T id="archived.archived-page.no-access">Only an Admin can restore deleted records.</T></p>;
  return (
    <>
      <PageHeader pageKey="settings.archived"
        title={<T id="archived.archived-page.title">Archived</T>}
        subtitle={<T id="archived.archived-page.subtitle">Records deleted from a table. Restore puts one back where it was.</T>}
      />
      <ErrorText message={error} />
      <PageGrid pageKey="settings.archived">
      <Block id="records" name="Archived records" h={16}>
      {deleted.error ? (
        <ErrorText message={deleted.error} />
      ) : !deleted.data ? (
        <LoadingSkeleton />
      ) : !deleted.data.length ? (
        <EmptyState title={<T id="archived.archived-page.empty">Nothing has been deleted.</T>} description={<T id="archived.archived-page.empty-hint">Deleted records show here until they are restored.</T>} />
      ) : (
        <Section title={<T id="archived.archived-page.deleted-records">Deleted records</T>}>
          <div className="table-card"><div className="table-scroll"><table>
            <thead><tr>
              <th><T id="archived.archived-page.column.name">Name</T></th>
              <th><T id="archived.archived-page.column.type">Type</T></th>
              <th><T id="archived.archived-page.column.deleted">Deleted</T></th>
              <th><T id="archived.archived-page.column.deleted-by">Deleted by</T></th>
              <th />
            </tr></thead>
            <tbody>{deleted.data.map((row) => (
              <tr key={row.id}>
                <td>{row.name || "—"}</td>
                <td><LabelT id="labels.deletable-entity" value={row.entityType}>{deletableLabels[row.entityType]}</LabelT></td>
                <td>{deletedOn(row.deletedAt)}</td>
                <td>{row.deletedBy?.name || "—"}</td>
                <td>
                  <Button variant="outline" disabled={busy === row.id} aria-label={`Restore ${row.name}`} onClick={async () => {
                    setBusy(row.id);
                    setError("");
                    try {
                      await deletionsApi.restore(row.entityType, [row.entityId]);
                      deleted.reload();
                    } catch (cause) {
                      setError((cause as Error).message);
                    } finally {
                      setBusy("");
                    }
                  }}><T id="archived.archived-page.restore">Restore</T></Button>
                  {isPurgeable(row.entityType) && (
                    <Button variant="destructive" disabled={busy === row.id} aria-label={`Delete ${row.name} permanently`}
                      onClick={() => setPurging(row)}>
                      <T id="archived.archived-page.purge">Delete permanently</T>
                    </Button>
                  )}
                </td>
              </tr>
            ))}</tbody>
          </table></div></div>
        </Section>
      )}
      </Block>
      <Block id="roles" name="Archived roles" h={10}>
        <Section title={<T id="archived.roles.title">Archived roles</T>}>
          <ErrorText message={roles.error} />
          {(roles.data ?? []).filter((role) => role.archived).length === 0 ?
            <p className="muted"><T id="archived.roles.empty">No archived roles.</T></p> :
            <ul>{(roles.data ?? []).filter((role) => role.archived).map((role) => <li key={role.key}>
              {role.label} <Button variant="outline" disabled={busy === role.key}
                onClick={async () => {
                  setBusy(role.key); setError("");
                  try {
                    await rolesApi.restore(role.key);
                    const next = await roles.refresh();
                    if (next) setRoles(next);
                    window.dispatchEvent(new Event("flowbase:policy-changed"));
                  } catch (cause) { setError((cause as Error).message); }
                  finally { setBusy(""); }
                }}><T id="archived.roles.restore">Restore role</T></Button>
            </li>)}</ul>}
        </Section>
      </Block>
      </PageGrid>
      {/* FLOW-400: removes the record's files from storage; no restore after. */}
      <ConfirmationDialog
        open={!!purging}
        onClose={() => setPurging(null)}
        title={<T id="archived.archived-page.purge-title">Delete permanently?</T>}
        confirmLabel={<T id="archived.archived-page.purge-confirm">Delete permanently</T>}
        onConfirm={async () => {
          if (!purging || !isPurgeable(purging.entityType)) return;
          await deletionsApi.purge(purging.entityType, [purging.entityId]);
          setPurging(null);
          deleted.reload();
        }}
      >
        <T id="archived.archived-page.purge-body" values={{ name: purging?.name ?? "" }}>
          {"\"{name}\" and all its files will be deleted for good. This can't be undone."}
        </T>
      </ConfirmationDialog>
    </>
  );
}
