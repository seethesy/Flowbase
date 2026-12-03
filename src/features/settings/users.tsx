import { Dropdown } from "../../components/ui/Dropdown";
import { formatPhone } from "../../../shared/phone";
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
import { Button, ErrorText, LoadingIndicator, RoleText, Section } from "../../components/shared";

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

// Settings › Staff (FLOW-471): the Users page's two cards. Both read the same
// "admin-users" list, so an invite shows in Staff access at once (FLOW-189).
const adminUsers = () => request(userSchema.array(), "/api/admin/users");
const messageOf = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

export function InviteUserCard() {
  const roles = useResource(["roles"], rolesApi.list);
  const users = useResource(["admin-users"], adminUsers);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Section title={<T id="users.user-list.invite-a-user">Invite a user</T>} collapsible>
      <ErrorText message={error} />
      {notice && <p role="status">{notice}</p>}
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
            await request(userSchema, "/api/admin/users", "POST", parsed.data);
            form.reset();
            setNotice(
              "Invitation email sent. The account activates on first Google sign-in.",
            );
          } catch (err) {
            setError(messageOf(err, "Unable to invite user."));
          } finally {
            setBusy(false);
            users.reload();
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
  );
}

export function StaffAccessCard() {
  const { actor } = usePermissions();
  const roles = useResource(["roles"], rolesApi.list);
  // One key: after a change the list reloads in place (FLOW-189), keeping the
  // current rows on screen until the new ones arrive.
  const resource = useResource(["admin-users"], adminUsers);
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
      setError(messageOf(err, "Unable to update user."));
    } finally {
      setBusy(false);
      resource.reload();
    }
  };
  return (
      <Section title={<T id="users.user-list.staff-access">Staff access</T>} collapsible>
        <ErrorText message={error} />
        {notice && <p role="status">{notice}</p>}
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
  );
}
