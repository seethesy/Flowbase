import { activeRoleKeys, roleLabelOf } from "../../../shared/access";
import { RoundCheck } from "../../components/ui/round-check";

// A Note's notes doc settings in live edit (FLOW-355): its title and Who can
// edit. Every role is ticked for a new Note (null: every role); Admin can
// always edit. A Note made before FLOW-355 has no setting: Admin only.
export function NoteSettings({
  name,
  title,
  editRoles,
  onChange,
}: {
  name: string;
  title: string | undefined;
  editRoles: string[] | null | undefined;
  onChange: (change: { noteTitle?: string; editRoles?: string[] | null }) => void;
}) {
  const roles = activeRoleKeys();
  const chosen = editRoles === null ? roles : (editRoles ?? ["admin"]);
  const toggle = (role: string, on: boolean) => {
    const next = roles.filter((each) => each === "admin" || (each === role ? on : chosen.includes(each)));
    onChange({ editRoles: next.length === roles.length ? null : next });
  };
  return (
    <div className="layout-note-settings">
      <label className="form-field">
        <span>Note title</span>
        <input aria-label={`${name} title`} value={title ?? ""} maxLength={200} placeholder="Note" onChange={(event) => onChange({ noteTitle: event.target.value })} />
      </label>
      <fieldset className="layout-note-roles">
        <legend>Who can edit</legend>
        {roles.map((role) => (
          <label key={role} className="task-check">
            <RoundCheck
              checked={role === "admin" || chosen.includes(role)}
              disabled={role === "admin"}
              onChange={(event) => toggle(role, event.target.checked)}
            />
            {roleLabelOf(role)}
          </label>
        ))}
      </fieldset>
    </div>
  );
}
