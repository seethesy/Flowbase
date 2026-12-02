import { Dropdown } from "../../components/ui/Dropdown";
import { formatPhone } from "../../../shared/phone";
import { Block, PageGrid } from "../../app/live-edit/page-grid";
import { usePermissions } from "../../app/permissions";
import { useState } from "react";
import { Link } from "react-router-dom";
import {
  inviteInputSchema,
  userSchema,
  type User,
  type UserAction,
} from "../../../shared/users";
import { activeRoleKeys } from "../../../shared/access";
import { useResource } from "../../app/useResource";
import { request } from "../../services/core";
import { Button, LoadingIndicator, PageHeader, RoleText, Section } from "../../components/shared";

import { roleLabel } from "../../services/users";
import { rolesApi } from "../../services/roles";
import { staffApi } from "../../services/staff";
import { T } from "../../app/copy";
const actions: Record<User["status"], UserAction[]> = {
  pending: ["resend", "revoke"],
  active: ["deactivate"],
  deactivated: ["reactivate"],
  revoked: [],
};
const labels: Record<UserAction, string> = {
  resend: "Resend invite",
  revoke: "Revoke invite",
  deactivate: "Deactivate",
  reactivate: "Reactivate",
};

export function UserManagement() {
  const permissions = usePermissions();
  if (!permissions.can("users.manage"))
    return <p role="alert"><T id="users.user-management.only-admin-can-manage-users">Only Admin can manage users.</T></p>;
  return <UserList />;
}

function UserList() {
  const { actor } = usePermissions();
  const roles = useResource(["roles"], rolesApi.list);
  // One key: after a change the list reloads in place (FLOW-189), keeping the
  // current rows on screen until the new ones arrive.
  const resource = useResource(
    ["admin-users"],
    () => request(userSchema.array(), "/api/admin/users"),
  );
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [editingEmail, setEditingEmail] = useState<string | null>(null);
  const [emailDraft, setEmailDraft] = useState("");
  const change = async (user: User, action: UserAction) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request(
        userSchema,
        `/api/admin/users/${user.id}/${action}`,
        "POST",
        {},
      );
      setNotice(
        action === "resend" ? "Invitation email sent." : "User updated.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update user.");
    } finally {
      setBusy(false);
      resource.reload();
    }
  };
  return (
    <>
      <PageHeader pageKey="settings.users"
        title={<T id="users.user-list.users">Users</T>}
        subtitle={<T id="users.user-list.invite-staff-and-manage-their">Invite staff and manage their access to Flowbase.</T>}
      />
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <PageGrid pageKey="settings.users">
      <Block id="invite" name="Invite a user" h={8}>
      <Section title={<T id="users.user-list.invite-a-user">Invite a user</T>}>
        <form
          className="user-invite-form"
          onSubmit={async (event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const parsed = inviteInputSchema.safeParse(
              Object.fromEntries(new FormData(form)),
            );
            if (!parsed.success) {
              setError(parsed.error.issues[0].message);
              return;
            }
            setBusy(true);
            setError("");
            setNotice("");
            try {
              await request(
                userSchema,
                "/api/admin/users",
                "POST",
                parsed.data,
              );
              form.reset();
              setNotice(
                "Invitation email sent. The account activates on first Google sign-in.",
              );
            } catch (err) {
              setError(
                err instanceof Error ? err.message : "Unable to invite user.",
              );
            } finally {
              setBusy(false);
              resource.reload();
            }
          }}
        >
          <label>
            <T id="users.user-list.email">Email</T>
            <input name="email" type="email" required maxLength={254} />
          </label>
          <label>
            <T id="users.user-list.role">Role</T>
            <Dropdown name="role" defaultValue="staff">
              {(roles.data?.filter((role) => !role.archived).map((role) => role.key) ?? activeRoleKeys()).map((r) => (
                <option key={r} value={r}>
                  {roleLabel(r)}
                </option>
              ))}
            </Dropdown>
          </label>
          <label>
            <T id="users.user-list.mobile-number">Mobile number</T>
            <input name="mobile" type="tel" required maxLength={40} />
          </label>
          <Button type="submit" disabled={busy}>
            <T id="users.user-list.send-invite">Send invite</T>
          </Button>
        </form>
      </Section>
      </Block>
      <Block id="staff-access" name="Staff access" h={24}>
      <Section title={<T id="users.user-list.staff-access">Staff access</T>}>
        {resource.error && <p role="alert"><T id="users.user-list.unable-to-load-users">Unable to load users.</T></p>}
        {!resource.data && !resource.error && (
          <LoadingIndicator compact label={<T id="users.user-list.loading-users">Loading users…</T>} />
        )}
        {resource.data?.map((user) => (
          <article className="user-access-row" key={user.id}>
            <div>
              <strong>
                {user.status === "revoked" ? (
                  user.name
                ) : (
                  <Link to={`/staff/${user.id}`}>{user.name}</Link>
                )}
              </strong>
              <p>
                {user.email} · <RoleText role={user.role} />
              </p>
              <p>
                {formatPhone(user.mobile)} · <RoleText role={user.status} id="labels.user-status" />
              </p>
            </div>
            <div>
              {user.status !== "revoked" && <label>
                <T id="users.user-list.assigned-role">Assigned role</T>
                <Dropdown aria-label={`Role for ${user.name}`} value={user.role} disabled={busy || user.id === actor?.userId}
                  onValueChange={async (role) => {
                    setBusy(true); setError("");
                    try { await staffApi.update(user.id, { role }); resource.reload(); }
                    catch (cause) { setError((cause as Error).message); }
                    finally { setBusy(false); }
                  }}>
                  {(roles.data ?? []).filter((role) => !role.archived).map((role) =>
                    <option key={role.key} value={role.key}>{role.label}</option>)}
                </Dropdown>
              </label>}
              {actions[user.status].map((action) => (
                <Button
                  key={action}
                  variant="outline"
                  disabled={busy}
                  onClick={() => void change(user, action)}
                >
                  {labels[action]}
                </Button>
              ))}
              {user.status !== "revoked" && <Button variant="outline" disabled={busy} onClick={() => { setEditingEmail(user.id); setEmailDraft(user.email); }}><T id="users.user-list.change-email">Change primary email</T></Button>}
            </div>
            {editingEmail === user.id && <form onSubmit={async (event) => {
              event.preventDefault(); setBusy(true); setError(""); setNotice("");
              try {
                await request(userSchema, `/api/admin/users/${user.id}/email`, "PUT", { email: emailDraft });
                setEditingEmail(null); setNotice("Contact email changed. The user's Google sign-in stays linked, and they were notified."); resource.reload();
              } catch (cause) { setError((cause as Error).message); }
              finally { setBusy(false); }
            }}><label><T id="users.user-list.primary-email">Primary contact email </T><input type="email" required maxLength={254} value={emailDraft} onChange={(event) => setEmailDraft(event.target.value)} /></label>
              <Button type="submit" disabled={busy}><T id="users.user-list.save-email">Save email</T></Button><Button type="button" variant="outline" onClick={() => setEditingEmail(null)}><T id="users.user-list.cancel-email">Cancel</T></Button></form>}
          </article>
        ))}
        {resource.data?.length === 0 && <p><T id="users.user-list.no-users-yet">No users yet.</T></p>}
      </Section>
      </Block>
      </PageGrid>
    </>
  );
}
