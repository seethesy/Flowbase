import { TrailBackLink } from "../../app/navigation-trail";
import { Block, PageGrid } from "../../app/live-edit/page-grid";
import { FieldCard } from "../../app/live-edit/field-card";
import { recordFieldEditor, RecordEditing } from "../../app/live-edit/record-editing";
import { RecordEditActions, useRecordEdit } from "../../components/shared/record-edit";
import { Dropdown } from "../../components/ui/Dropdown";
import { formatPhone } from "../../../shared/phone";

import { useState, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router-dom";
import type { ColumnDef } from "@tanstack/react-table";
import { usePermissions } from "../../app/permissions";
import { useResource } from "../../app/useResource";
import { activeRoleKeys, roleKeySchema } from "../../../shared/access";

// A stored role key, custom roles too (FLOW-393).
type Role = string;
import type { StaffMember, StaffUpdate } from "../../../shared/staff";
import { staffApi } from "../../services/staff";
import {
  Button,
  DataTable,
  DetailDrawer,
  FilterBar,
  FormField,
  LoadingSkeleton,
  PageHeader,
  RoleText,
  SearchInput,
  Section,
  ErrorText,
} from "../../components/shared";
import { FilterItem } from "../../components/table-filters";
import { ListCheckboxes, useListLabels } from "../common/list-fields";
import { roleLabel } from "../../services/users";
import { dateTimeLabel } from "../inventory/inventory-labels";
import "../settings/settings.css";
import { RoundCheck } from "../../components/ui/round-check";
import { T, useCopy } from "../../app/copy";
import { userSchema } from "../../../shared/users";
import { request } from "../../services/core";
import { useDeletable } from "../../app/live-edit/deletable";
import "./staff.css";

// Staff directory and profiles (FLOW-40): one list of staff with the positions they
// can work. Phone numbers show to FT+ and to the person; notes to FT+.

const statusLabel = (member: StaffMember) =>
  member.active
    ? "Active"
    : member.status === "pending"
      ? "Invited"
      : "Inactive";
const mobileLabel = (mobile: string | null) =>
  mobile === null ? "Hidden" : mobile ? formatPhone(mobile) : "—";
// Drives / Has a car (FLOW-333): Yes, No or not set.
const yesNoLabel = (value: boolean | null) => (value === null ? "—" : value ? "Yes" : "No");
const yesNoValue = (value: boolean | null) => (value === null ? "" : value ? "yes" : "no");
const yesNoParse = (value: string) => (value === "yes" ? true : value === "no" ? false : null);
const yesNoOptions = [
  { value: "", label: "Not set" },
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
];
const yesNoMatches = (filter: string, value: boolean | null) =>
  !filter || (filter === "unset" ? value === null : yesNoValue(value) === filter);
const hiddenLabel = (value: string | null) => (value === null ? "Hidden" : value || "—");
// Staff without an account have a blank role (FLOW-270 A3).
const roleOf = (member: StaffMember) => (member.role ? roleLabel(member.role) : "");
const assignableRoles = (adminToo: boolean) =>
  activeRoleKeys().filter((role) => adminToo || role !== "admin");

// Staffing › Staff directory (FLOW-270): Name, Positions, Role (Admin and
// Technical only), Phone, Email and Status. Clicking a row opens the profile.
export function StaffDirectory() {
  const { actor, can } = usePermissions();
  const searchNameOrEmailPlaceholder = useCopy("staff.staff-directory.search-name-or-email.placeholder", "Search name or email…");
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [position, setPosition] = useState("");
  const [role, setRole] = useState("");
  const [inactive, setInactive] = useState(false);
  const [drives, setDrives] = useState("");
  const [hasCar, setHasCar] = useState("");
  const [adding, setAdding] = useState(false);
  const [bulkError, setBulkError] = useState("");
  const staff = useResource(
    ["staff"],
    () => staffApi.list(),
  );
  const deletable = useDeletable("staff_member", () => staff.reload());
  const manage = can("users.manage");
  // Role column, Role filter and bulk Change role: Admin and Technical (A5).
  const roles = can("staff.roles");
  const listed = useListLabels("staff_position");
  const positions = [
    ...new Set([
      ...listed,
      ...(staff.data ?? []).flatMap((member) => member.positions),
    ]),
  ];
  const term = search.toLowerCase();
  const data = (staff.data ?? []).filter(
    (member) =>
      (inactive || member.active) &&
      (!position || member.positions.includes(position)) &&
      (!roles || !role || (role === "none" ? member.role === null : member.role === role)) &&
      yesNoMatches(drives, member.drives) &&
      yesNoMatches(hasCar, member.hasCar) &&
      `${member.name} ${member.email}`.toLowerCase().includes(term),
  );
  const changeRoles = async (ids: string[], clear: () => void, next: Role) => {
    setBulkError("");
    const failed: string[] = [];
    for (const id of ids) {
      const member = data.find((row) => row.id === id);
      if (!member?.hasAccount || id === actor?.userId) continue;
      try { await staffApi.update(id, { role: next }); }
      catch (e) { failed.push(`${member.name}: ${(e as Error).message}`); }
    }
    if (failed.length) setBulkError(failed.join(" "));
    clear();
    staff.reload();
  };
  // FLOW-407: the directory is read-only; every change is made on the staff
  // page's Edit mode. A row (or its name) opens the page.
  const roleColumn: ColumnDef<StaffMember, unknown> = {
      id: "role",
      header: "Role",
      accessorFn: roleOf,
      cell: ({ row }) => row.original.role ? <RoleText role={row.original.role} /> : "",
  };
  const columns: ColumnDef<StaffMember, unknown>[] = [
    { accessorKey: "name", header: "Name" },
    {
      // Positions show as chips.
      id: "positions",
      header: "Positions",
      accessorFn: (member) => member.positions.join(", "),
      cell: ({ row }) => row.original.positions.length
        ? <span className="staff-position-chips">{row.original.positions.map((name) => <span key={name} className="badge neutral">{name}</span>)}</span>
        : "—",
      meta: { csv: (member) => member.positions.join("; ") },
    },
    ...(roles ? [roleColumn] : []),
    {
      id: "mobile",
      header: "Phone",
      accessorFn: (member) => mobileLabel(member.mobile),
      meta: { fieldGroup: "staff_contact", csv: (member) => member.mobile ?? "" },
    },
    { accessorKey: "email", header: "Email" },
    { id: "status", header: "Status", accessorFn: statusLabel },
    // Profile details (FLOW-333): staff ID and address follow the phone
    // number's rule; drives and has a car show to everyone.
    { id: "employeeId", header: "Staff ID", accessorFn: (member) => hiddenLabel(member.employeeId),
      meta: { fieldGroup: "staff_contact", csv: (member) => member.employeeId ?? "" } },
    { id: "address", header: "Address", accessorFn: (member) => hiddenLabel(member.address),
      meta: { fieldGroup: "staff_contact", csv: (member) => member.address ?? "" } },
    { id: "drives", header: "Drives", accessorFn: (member) => yesNoLabel(member.drives),
      meta: { csv: (member) => (member.drives === null ? "" : yesNoLabel(member.drives)) } },
    { id: "hasCar", header: "Has a car", accessorFn: (member) => yesNoLabel(member.hasCar),
      meta: { csv: (member) => (member.hasCar === null ? "" : yesNoLabel(member.hasCar)) } },
  ];
  return (
    <>
      <PageHeader pageKey="staff.list"
        title={<T id="staff.staff-directory.staff">Staff</T>}
        subtitle={<T id="staff.staff-directory.who-works-for-the-business">Who works for the business and the positions they can work.</T>}
        eyebrow={<T id="staff.staff-directory.team">TEAM</T>}
      >
        {manage && <Button onClick={() => setAdding(true)}><T id="staff.staff-directory.add-staff-without-account">Add staff without an account</T></Button>}
      </PageHeader>
      <PageGrid pageKey="staff.list">
      <Block id="filters" name="Filters" h={5}>
      {/* FLOW-391: the Admin adds, hides and reorders these filters in live edit. */}
      <FilterBar table="staff.staff-directory">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder={searchNameOrEmailPlaceholder} copyId="staff.staff-directory.search-name-or-email.placeholder"
        />
        <FilterItem id="position" name="Position">
        <Dropdown
          aria-label="Position"
          value={position}
          onChange={(e) => setPosition(e.target.value)}
        >
          <option value="">All positions</option>
          {positions.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </Dropdown>
        </FilterItem>
        {roles && (
          <FilterItem id="role" name="Role">
          <Dropdown aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">All roles</option>
            {activeRoleKeys().map((option) => <option key={option} value={option}>{roleLabel(option)}</option>)}
            <option value="none">No account</option>
          </Dropdown>
          </FilterItem>
        )}
        <FilterItem id="drives" name="Drives">
        <Dropdown aria-label="Drives" value={drives} onChange={(e) => setDrives(e.target.value)}>
          <option value="">Drives: any</option>
          <option value="yes">Drives: yes</option>
          <option value="no">Drives: no</option>
          <option value="unset">Drives: not set</option>
        </Dropdown>
        </FilterItem>
        <FilterItem id="has-car" name="Has a car">
        <Dropdown aria-label="Has a car" value={hasCar} onChange={(e) => setHasCar(e.target.value)}>
          <option value="">Has a car: any</option>
          <option value="yes">Has a car: yes</option>
          <option value="no">Has a car: no</option>
          <option value="unset">Has a car: not set</option>
        </Dropdown>
        </FilterItem>
        <label className="checkbox-filter">
          <RoundCheck
            checked={inactive}
            onChange={(e) => setInactive(e.target.checked)}
          />
          <T id="staff.staff-directory.show-inactive">Show inactive</T>
        </label>
        <span className="result-count"><T id="staff.staff-directory.staff-2" values={{ dataCount: data.length }}>{"{dataCount} staff"}</T></span>
      </FilterBar>
      </Block>
      <Block id="list" name="List" h={24}>
      <ErrorText message={bulkError} />
      {staff.error ? (
        <ErrorText message={staff.error} />
      ) : staff.loading && !staff.data ? (
        <LoadingSkeleton />
      ) : (
        <DataTable copyKey="staff.staff-directory"
          data={data}
          columns={columns}
          onRow={(member) => navigate(`/staff/${member.id}`)}
          label={<T id="staff.staff-directory.staff-3">staff</T>}
          exportName="staff"
          selection={manage || roles ? {
            rowId: (row) => row.id,
            ...deletable,
            actions: roles
              ? (ids, clear) => (
                  <Dropdown
                    variant="dark"
                    aria-label="Change role"
                    value=""
                    options={[
                      { value: "", label: <T id="staff.staff-directory.change-role">Change role</T>, text: "Change role" },
                      ...assignableRoles(manage).map((value) => ({ value, label: <RoleText role={value} />, text: roleLabel(value) })),
                    ]}
                    onValueChange={(next) => next && void changeRoles(ids, clear, roleKeySchema.parse(next))}
                  />
                )
              : undefined,
          } : undefined}
        />
      )}
      </Block>
      </PageGrid>
      {adding && <AddStaffForm onClose={() => setAdding(false)} onSaved={(member) => { setAdding(false); staff.reload(); navigate(`/staff/${member.id}`); }} />}
    </>
  );
}

// An Admin adds a staff member who has no Flowbase account (FLOW-270 A3): no
// invite and no sign-in; their Role stays blank and they get no notifications.
function AddStaffForm({ onClose, onSaved }: { onClose: () => void; onSaved: (member: StaffMember) => void }) {
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [positions, setPositions] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!name.trim()) return setError("Name is required.");
    setSaving(true); setError("");
    try { onSaved(await staffApi.create({ name: name.trim(), mobile: mobile.trim(), positions })); }
    catch (e) { setError((e as Error).message); }
    finally { setSaving(false); }
  };
  return (
    <DetailDrawer open onClose={onClose}
      title={<T id="staff.add-staff-form.add-staff-without-account">Add staff without an account</T>}
      description={<T id="staff.add-staff-form.no-invite-no-sign-in">No invite is sent and they can't sign in. They can be scheduled on shifts and never get notifications.</T>}>
      <form className="settings-form" noValidate onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <ErrorText message={error} />
        <FormField label="Name"><input value={name} maxLength={200} onChange={(event) => setName(event.target.value)} /></FormField>
        <FormField label="Phone number"><input type="tel" value={mobile} maxLength={40} onChange={(event) => setMobile(event.target.value)} /></FormField>
        <ListCheckboxes list="staff_position" legend="Positions" values={positions} onChange={setPositions} />
        <div className="form-actions">
          <Button type="submit" disabled={saving}><T id="staff.add-staff-form.add-staff">Add staff</T></Button>
          <Button type="button" variant="outline" onClick={onClose}><T id="staff.add-staff-form.cancel">Cancel</T></Button>
        </div>
      </form>
    </DetailDrawer>
  );
}

export function StaffDetail() {
  const { id = "" } = useParams();
  return (
    <>
      <TrailBackLink to="/staff">
        <T id="staff.staff-detail.all-staff">← All staff</T>
      </TrailBackLink>
      <StaffProfile id={id} />
    </>
  );
}

// One staff member's profile. Admin edits everything; the person edits their own
// phone number, secondary email and SMS consent; everyone else reads it. Edit
// mode is in place and follows the page layout (FLOW-407, FLOW-388): each shown
// field is its input where it shows. Nobody changes their own role.
type StaffDraft = {
  name: string;
  mobile: string;
  secondaryEmail: string;
  role: Role | null;
  positions: string[];
  smsConsent: boolean;
  address: string;
  drives: boolean | null;
  hasCar: boolean | null;
  notes: string;
  status: "active" | "deactivated";
};
const staffDraftOf = (member: StaffMember): StaffDraft => ({
  name: member.name,
  mobile: member.mobile ?? "",
  secondaryEmail: member.secondaryEmail ?? "",
  role: member.role,
  positions: member.positions,
  smsConsent: member.smsConsent,
  address: member.address ?? "",
  drives: member.drives,
  hasCar: member.hasCar,
  notes: member.notes ?? "",
  status: member.active ? "active" : "deactivated",
});
// What this viewer may change on this person's page.
function staffEditable(member: StaffMember, manage: boolean, own: boolean) {
  return {
    name: manage,
    mobile: (manage || own) && member.mobile !== null,
    secondaryEmail: manage || own,
    email: manage && member.hasAccount,
    role: manage && member.hasAccount && !own,
    positions: manage,
    smsConsent: manage || own,
    address: manage && member.address !== null,
    drives: manage,
    hasCar: manage,
    notes: manage && member.notes !== null,
    // People with an account change status in Settings › Users (FLOW-270 A3).
    status: manage && !member.hasAccount,
  };
}

export function StaffProfile({
  id,
  heading = true,
}: {
  id: string;
  heading?: boolean;
}) {
  const permissions = usePermissions();
  const member = useResource(
    ["staff", id],
    () => staffApi.get(id),
  );
  const manage = permissions.can("users.manage");
  const own = permissions.actor?.userId === id;
  const edit = useRecordEdit({
    record: member.data,
    draftOf: staffDraftOf,
    save: (current: StaffMember, draft: StaffDraft) => {
      const may = staffEditable(current, manage, own);
      const input: StaffUpdate = {
        ...(may.name && { name: draft.name.trim() }),
        ...(may.mobile && { mobile: draft.mobile.trim() }),
        ...(may.secondaryEmail && { secondaryEmail: draft.secondaryEmail }),
        ...(may.role && draft.role && draft.role !== current.role && { role: roleKeySchema.parse(draft.role) }),
        ...(may.positions && { positions: draft.positions }),
        ...(may.smsConsent && { smsConsent: draft.smsConsent }),
        ...(may.address && { address: draft.address }),
        ...(may.drives && { drives: draft.drives }),
        ...(may.hasCar && { hasCar: draft.hasCar }),
        ...(may.notes && { notes: draft.notes }),
        ...(may.status && { status: draft.status }),
      };
      return staffApi.update(current.id, input);
    },
    load: staffApi.get,
    onSaved: member.replace,
    what: "staff member",
  });
  if (member.error) return <ErrorText message={member.error} />;
  if (!member.data) return <LoadingSkeleton />;
  const data = member.data;
  const actions = (manage || own) && (
    <RecordEditActions editing={edit.editing} dirty={edit.dirty} saving={edit.saving}
      onEdit={edit.start} onCancel={edit.cancel}
      onSave={() => void edit.submit((draft: StaffDraft) =>
        // Staff without an account may have no phone number yet (FLOW-270 A3).
        data.hasAccount && staffEditable(data, manage, own).mobile && !draft.mobile.trim() ? "Mobile number is required."
        : manage && !draft.name.trim() ? "Name is required." : null)} />
  );
  return (
    <>
      {heading ? (
        <PageHeader pageKey="staff.detail"
          title={data.name}
          subtitle={data.role ? <RoleText role={data.role} /> : <T id="staff.staff-profile.no-account">No Flowbase account</T>}
        >{actions}</PageHeader>
      ) : actions && <div className="page-actions staff-profile-actions">{actions}</div>}
      <ErrorText message={edit.error} />
      <StaffSummary member={data} manage={manage} own={own}
        draft={edit.draft} set={edit.set} />
    </>
  );
}

// The primary email: changed through its own flow (the Google sign-in stays
// linked and the person is told), from the page's Edit mode.
function EmailChange({ member }: { member: StaffMember }) {
  const [changing, setChanging] = useState(false);
  const [email, setEmail] = useState(member.email);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true); setError("");
    try {
      await request(userSchema, `/api/admin/users/${member.id}/email`, "PUT", { email });
      window.location.reload();
    } catch (cause) { setError((cause as Error).message); }
    finally { setSaving(false); }
  };
  return changing ? (
    <span className="email-edit-row">
      <input type="email" aria-label="Primary email" value={email} maxLength={254} onChange={(event) => setEmail(event.target.value)} />
      <Button type="button" disabled={saving} onClick={() => void save()}><T id="staff.staff-form.save-email">Save email</T></Button>
      <Button type="button" variant="outline" onClick={() => setChanging(false)}><T id="staff.staff-form.cancel-email">Cancel</T></Button>
      <ErrorText message={error} />
    </span>
  ) : (
    <span className="email-edit-row">
      {member.email || "—"}
      <Button type="button" variant="outline" onClick={() => setChanging(true)}><T id="staff.staff-form.change-email">Change</T></Button>
    </span>
  );
}

function StaffSummary({ member, manage, own, draft, set }: {
  member: StaffMember; manage: boolean; own: boolean;
  draft: StaffDraft | null; set: <K extends keyof StaffDraft>(key: K, value: StaffDraft[K]) => void;
}) {
  const positions = useListLabels("staff_position");
  const may = staffEditable(member, manage, own);
  const yesNo = (key: "drives" | "hasCar", label: string) => draft && (
    <Dropdown aria-label={label} variant="field" value={yesNoValue(draft[key])}
      options={yesNoOptions} onValueChange={(next) => set(key, yesNoParse(next))} />
  );
  // Each field's input in Edit mode, null where this viewer can't change it.
  const inputs: Partial<Record<string, ReactNode | null>> = draft ? {
    name: may.name ? <input aria-label="Name" value={draft.name} maxLength={200} onChange={(event) => set("name", event.target.value)} /> : null,
    email: may.email ? <EmailChange member={member} /> : null,
    mobile: may.mobile ? <input aria-label="Phone number" type="tel" value={draft.mobile} maxLength={40} onChange={(event) => set("mobile", event.target.value)} /> : null,
    secondaryEmail: may.secondaryEmail ? <input aria-label="Secondary email" type="email" value={draft.secondaryEmail} maxLength={254} onChange={(event) => set("secondaryEmail", event.target.value)} /> : null,
    role: may.role ? (
      <Dropdown aria-label="Role" variant="field" value={draft.role ?? ""}
        options={activeRoleKeys().map((role) => ({ value: role, label: roleLabel(role) }))}
        onValueChange={(next) => set("role", next)} />
    ) : null,
    positions: may.positions ? <ListCheckboxes list="staff_position" legend="Positions" values={draft.positions} onChange={(next) => set("positions", next)} /> : null,
    smsConsent: may.smsConsent ? (
      <label className="staff-consent"><RoundCheck checked={draft.smsConsent} onChange={(event) => set("smsConsent", event.target.checked)} /><T id="staff.staff-form.sms-consent">Text me work updates (SMS)</T></label>
    ) : null,
    address: may.address ? <textarea aria-label="Address" rows={3} value={draft.address} maxLength={1000} onChange={(event) => set("address", event.target.value)} /> : null,
    drives: may.drives ? yesNo("drives", "Drives") : null,
    hasCar: may.hasCar ? yesNo("hasCar", "Has a car") : null,
    notes: may.notes ? <textarea aria-label="Staff notes" rows={5} value={draft.notes} maxLength={5000} onChange={(event) => set("notes", event.target.value)} /> : null,
    status: may.status ? (
      <Dropdown aria-label="Status" variant="field" value={draft.status}
        options={[{ value: "active", label: "Active" }, { value: "deactivated", label: "Inactive" }]}
        onValueChange={(next) => set("status", next === "active" ? "active" : "deactivated")} />
    ) : null,
    employeeId: null,
    active: null,
    // Pay changes on Staffing › Payroll (FLOW-270).
    payType: null,
    payRate: null,
  } : {};
  const editor = draft ? recordFieldEditor({ source: "staff", inputs }) : null;
  // A fact as its value, or in Edit mode its input where this viewer may change it.
  const fact = (label: ReactNode, field: string, value: ReactNode, className?: string) => (
    <div><dt>{label}</dt><dd className={className}>{draft && inputs[field] ? inputs[field] : value}</dd></div>
  );
  return (
    <RecordEditing source="staff" editor={editor}>
    <PageGrid pageKey="staff.detail" record={{ source: "staff", id: member.id, row: member as unknown as Record<string, unknown> }}>
      <Block id="staff-facts" name="Employee profile" w={6} h={12}>
      <FieldCard cardKey="staff-facts" source="staff" row={member as unknown as Record<string, unknown>}
        title={<T id="staff.staff-summary.employee-profile">Employee profile</T>}
        fields={["name", "email", "mobile", "role"]}>
      <Section title={<T id="staff.staff-summary.employee-profile">Employee profile</T>}>
        <dl className="employee-profile-grid staff-profile-readonly">
          {fact(<T id="staff.staff-summary.name">Name</T>, "name", member.name)}
          {fact(<T id="staff.staff-summary.primary-email">Primary email</T>, "email", member.email || "—")}
          {fact(<T id="staff.staff-summary.mobile">Phone number</T>, "mobile", mobileLabel(member.mobile))}
          {fact(<T id="staff.staff-summary.secondary-email">Secondary email (optional)</T>, "secondaryEmail", member.secondaryEmail || "—")}
        </dl>
      </Section>
      </FieldCard>
      </Block>
      <Block id="staff-positions" name="Staff profile" w={6} h={12}>
      <Section title={<T id="staff.staff-profile.staff-profile">Staff profile</T>}>
        {draft && inputs.role ? <FormField label="Role">{inputs.role}</FormField> : (
          <p className="staff-role">{member.role ? <RoleText role={member.role} /> : <T id="staff.staff-profile.no-account">No Flowbase account</T>}</p>
        )}
        {draft && inputs.positions ? inputs.positions : (
          <div className="staff-positions-grid">{[...new Set([...positions, ...member.positions])].map((position) =>
            <label key={position}><RoundCheck checked={member.positions.includes(position)} disabled readOnly />{position}</label>)}</div>
        )}
        {draft && inputs.smsConsent ? inputs.smsConsent : (
          <label className="staff-consent"><RoundCheck checked={member.smsConsent} disabled readOnly /><T id="staff.staff-form.sms-consent">Text me work updates (SMS)</T></label>
        )}
        {member.smsConsentAt && <p className="settings-hint"><T id="staff.staff-form.opted-in">Opted in </T>{dateTimeLabel(member.smsConsentAt)}.</p>}
      </Section>
      </Block>
      <Block id="staff-details" name="Details" w={6} h={10}>
      <Section title={<T id="staff.staff-summary.details">Details</T>}>
        <dl className="employee-profile-grid staff-profile-readonly">
          <div><dt><T id="staff.staff-summary.staff-id">Staff ID</T></dt><dd title="Last digits of the phone number">{hiddenLabel(member.employeeId)}</dd></div>
          {fact(<T id="staff.staff-summary.status">Status</T>, "status", statusLabel(member))}
          {fact(<T id="staff.staff-summary.address">Address</T>, "address", hiddenLabel(member.address), "staff-address")}
          {fact(<T id="staff.staff-summary.drives">Drives</T>, "drives", yesNoLabel(member.drives))}
          {fact(<T id="staff.staff-summary.has-a-car">Has a car</T>, "hasCar", yesNoLabel(member.hasCar))}
        </dl>
      </Section>
      </Block>
      {member.notes !== null && (
        <Block id="staff-notes" name="Notes" w={6} h={10}>
        <Section title={<T id="staff.staff-notes.notes">Notes</T>}>
          {draft && inputs.notes ? inputs.notes : <p className="staff-notes">{member.notes || "—"}</p>}
        </Section>
        </Block>
      )}
    </PageGrid>
    </RecordEditing>
  );
}
