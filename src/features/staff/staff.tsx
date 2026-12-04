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
import { approvalsApi } from "../../services/approvals";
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
  InfoItem,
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
// phone number and SMS consent; everyone else reads it. Edit mode is in place
// and follows the page layout (FLOW-415, as on the client page, FLOW-413):
// each field box shows its input where the field shows, with one Save and
// Cancel for the whole page.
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
    save: (record, draft) => staffApi.update(record.id, staffInputOf(record, draft, manage, own)),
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
      onSave={() => void edit.submit((draft) => staffDraftProblem(data, draft, manage))} />
  );
  return (
    <>
      {heading ? (
        <PageHeader pageKey="staff.detail"
          title={data.name}
          subtitle={data.role ? <RoleText role={data.role} /> : <T id="staff.staff-profile.no-account">No Flowbase account</T>}
        >{actions}</PageHeader>
      ) : actions && <div className="page-actions">{actions}</div>}
      <ErrorText message={edit.error} />
      <StaffSummary member={data} manage={manage} own={own} draft={edit.draft} set={edit.set} onChanged={member.replace} />
    </>
  );
}

type Draft = {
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
  // Active or Inactive, for staff without an account (FLOW-270 A3).
  status: "active" | "deactivated";
  // FLOW-513: the Admin edits them directly.
  proposalTitle: string;
  proposalBio: string;
};
const staffDraftOf = (member: StaffMember): Draft => ({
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
  status: member.status === "deactivated" ? "deactivated" : "active",
  proposalTitle: member.proposalTitle,
  proposalBio: member.proposalBio,
});
const staffDraftProblem = (member: StaffMember, draft: Draft, manage: boolean) =>
  // Staff without an account may have no phone number yet (FLOW-270 A3).
  member.hasAccount && member.mobile !== null && !draft.mobile.trim()
    ? "Mobile number is required."
    : manage && !draft.name.trim()
      ? "Name is required."
      : null;
// One request for the whole page. Admin sends everything they can see; the
// person sends their own phone, secondary email and SMS consent. Nobody
// changes their own role.
function staffInputOf(member: StaffMember, draft: Draft, manage: boolean, own: boolean): StaffUpdate {
  const mobile = draft.mobile.trim();
  const contact = {
    ...(member.mobile !== null && (mobile || member.hasAccount) ? { mobile } : {}),
    secondaryEmail: draft.secondaryEmail,
    smsConsent: draft.smsConsent,
  };
  if (!manage) return contact;
  return {
    ...contact,
    name: draft.name.trim(),
    positions: draft.positions,
    drives: draft.drives,
    hasCar: draft.hasCar,
    ...(member.address !== null ? { address: draft.address } : {}),
    ...(member.notes !== null ? { notes: draft.notes } : {}),
    proposalTitle: draft.proposalTitle,
    proposalBio: draft.proposalBio,
    ...(draft.role && member.hasAccount && !own && draft.role !== member.role ? { role: roleKeySchema.parse(draft.role) } : {}),
    ...(!member.hasAccount && draft.status !== staffDraftOf(member).status ? { status: draft.status } : {}),
  };
}

// The page's inputs by field key (FLOW-415): each shows in the box that shows
// its field; null shows the value (not this person's to change, or calculated).
function staffInputs(member: StaffMember, draft: Draft, set: <K extends keyof Draft>(key: K, value: Draft[K]) => void, manage: boolean, own: boolean): Partial<Record<string, ReactNode | null>> {
  const yesNo = (key: "drives" | "hasCar", label: string) => (
    <Dropdown aria-label={label} variant="field" value={yesNoValue(draft[key])} options={yesNoOptions}
      onValueChange={(next) => set(key, yesNoParse(next))} />
  );
  return {
    name: manage ? <input aria-label="Name" value={draft.name} maxLength={200} onChange={(event) => set("name", event.target.value)} /> : null,
    email: manage && member.hasAccount ? <StaffEmailChange member={member} /> : null,
    mobile: (manage || own) && member.mobile !== null
      ? <input aria-label="Mobile" type="tel" value={draft.mobile} maxLength={40} onChange={(event) => set("mobile", event.target.value)} />
      : null,
    role: manage && member.hasAccount && !own ? (
      <Dropdown aria-label="Role" variant="field" value={draft.role ?? ""}
        options={assignableRoles(true).map((role) => ({ value: role, label: roleLabel(role) }))}
        onValueChange={(next) => set("role", next)} />
    ) : null,
    positions: manage ? <ListCheckboxes list="staff_position" legend="Positions" values={draft.positions} onChange={(positions) => set("positions", positions)} /> : null,
    status: manage && !member.hasAccount ? (
      <Dropdown aria-label="Account status" variant="field" value={draft.status}
        options={[{ value: "active", label: "Active" }, { value: "deactivated", label: "Inactive" }]}
        onValueChange={(next) => set("status", next === "deactivated" ? "deactivated" : "active")} />
    ) : null,
    active: null,
    address: manage && member.address !== null
      ? <textarea aria-label="Address" rows={3} value={draft.address} maxLength={1000} onChange={(event) => set("address", event.target.value)} />
      : null,
    employeeId: null,
    drives: manage ? yesNo("drives", "Drives") : null,
    hasCar: manage ? yesNo("hasCar", "Has a car") : null,
    notes: manage && member.notes !== null
      ? <textarea aria-label="Notes" rows={5} value={draft.notes} maxLength={5000} onChange={(event) => set("notes", event.target.value)} />
      : null,
    payType: null,
    payRate: null,
  };
}

// An account's contact email changes on its own (the existing email-change
// flow): the user is notified and keeps their Google sign-in.
function StaffEmailChange({ member }: { member: StaffMember }) {
  const [changing, setChanging] = useState(false);
  const [email, setEmail] = useState(member.email);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const saveEmail = async () => {
    setSaving(true); setError("");
    try {
      await request(userSchema, `/api/admin/users/${member.id}/email`, "PUT", { email });
      window.location.reload();
    } catch (cause) { setError((cause as Error).message); }
    finally { setSaving(false); }
  };
  return (
    <span className="email-edit-row">
      {changing ? (
        <>
          <input aria-label="Email" type="email" value={email} maxLength={254} onChange={(event) => setEmail(event.target.value)} />
          <Button type="button" disabled={saving} onClick={() => void saveEmail()}><T id="staff.staff-form.save-email">Save email</T></Button>
          <Button type="button" variant="outline" onClick={() => setChanging(false)}><T id="staff.staff-form.cancel-email">Cancel</T></Button>
        </>
      ) : (
        <>
          <input aria-label="Email" type="email" value={member.email} readOnly />
          <Button type="button" variant="outline" onClick={() => setChanging(true)}><T id="staff.staff-form.change-email">Change</T></Button>
        </>
      )}
      <ErrorText message={error} />
    </span>
  );
}

function StaffSummary({ member, manage, own, draft, set, onChanged }: {
  member: StaffMember; manage: boolean; own: boolean; draft: Draft | null;
  set: <K extends keyof Draft>(key: K, value: Draft[K]) => void;
  onChanged: (member: StaffMember) => void;
}) {
  const positions = useListLabels("staff_position");
  const inputs = draft ? staffInputs(member, draft, set, manage, own) : {};
  const editor = draft ? recordFieldEditor({ source: "staff", inputs }) : null;
  const input = (field: string) => (field in inputs ? (inputs[field] ?? undefined) : undefined);
  const row = member as unknown as Record<string, unknown>;
  return (
    <RecordEditing source="staff" editor={editor}>
    <PageGrid pageKey="staff.detail" record={{ source: "staff", id: member.id, row }}>
      <Block id="staff-facts" name="Employee profile" w={6} h={12}>
      <FieldCard cardKey="staff-facts" source="staff" row={row}
        title={<T id="staff.staff-summary.employee-profile">Employee profile</T>}
        fields={["name", "email", "mobile", "role"]}>
      <Section title={<T id="staff.staff-summary.employee-profile">Employee profile</T>}>
        {draft ? (
          <div className="info-grid">
            <InfoItem label={<T id="staff.staff-summary.name">Name</T>} editing input={input("name")}>{member.name}</InfoItem>
            <InfoItem label={<T id="staff.staff-summary.primary-email">Primary email</T>} editing input={input("email")}>{member.email || "—"}</InfoItem>
            <InfoItem label={<T id="staff.staff-summary.mobile">Phone number</T>} editing input={input("mobile")}>{mobileLabel(member.mobile)}</InfoItem>
            <InfoItem label={<T id="staff.staff-summary.secondary-email">Secondary email (optional)</T>} editing
              input={<input aria-label="Secondary email (optional)" type="email" value={draft.secondaryEmail} maxLength={254} onChange={(event) => set("secondaryEmail", event.target.value)} />}>
              {member.secondaryEmail || "—"}
            </InfoItem>
          </div>
        ) : (
          <dl className="employee-profile-grid staff-profile-readonly">
            <div><dt><T id="staff.staff-summary.name">Name</T></dt><dd>{member.name}</dd></div>
            <div><dt><T id="staff.staff-summary.primary-email">Primary email</T></dt><dd>{member.email || "—"}</dd></div>
            <div><dt><T id="staff.staff-summary.mobile">Phone number</T></dt><dd>{mobileLabel(member.mobile)}</dd></div>
            <div><dt><T id="staff.staff-summary.secondary-email">Secondary email (optional)</T></dt><dd>{member.secondaryEmail || "—"}</dd></div>
          </dl>
        )}
      </Section>
      </FieldCard>
      </Block>
      <Block id="staff-positions" name="Staff profile" w={6} h={12}>
      <Section title={<T id="staff.staff-profile.staff-profile">Staff profile</T>}>
        {draft && input("role") ? (
          <InfoItem label={<T id="staff.staff-form.role">Role</T>} editing input={input("role")}>{roleOf(member)}</InfoItem>
        ) : (
          <p className="staff-role">{member.role ? <RoleText role={member.role} /> : <T id="staff.staff-profile.no-account">No Flowbase account</T>}</p>
        )}
        {draft && input("status") && (
          <InfoItem label={<T id="staff.staff-form.status">Status</T>} editing input={input("status")}>{statusLabel(member)}</InfoItem>
        )}
        {draft && input("positions") ? input("positions") : (
          <div className="staff-positions-grid">{[...new Set([...positions, ...member.positions])].map((position) =>
            <label key={position}><RoundCheck checked={member.positions.includes(position)} disabled readOnly />{position}</label>)}</div>
        )}
        {draft && (
          <label className="staff-consent"><RoundCheck checked={draft.smsConsent} onChange={(event) => set("smsConsent", event.target.checked)} /><T id="staff.staff-form.sms-consent">Text me work updates (SMS)</T></label>
        )}
        {draft && member.smsConsentAt && <p className="settings-hint"><T id="staff.staff-form.opted-in">Opted in </T>{dateTimeLabel(member.smsConsentAt)}.</p>}
      </Section>
      </Block>
      <Block id="staff-details" name="Details" w={6} h={10}>
      <Section title={<T id="staff.staff-summary.details">Details</T>}>
        {draft ? (
          <div className="info-grid">
            <InfoItem label={<T id="staff.staff-summary.staff-id">Staff ID</T>} editing>{hiddenLabel(member.employeeId)}</InfoItem>
            <InfoItem wide label={<T id="staff.staff-summary.address">Address</T>} editing input={input("address")}>{hiddenLabel(member.address)}</InfoItem>
            <InfoItem label={<T id="staff.staff-summary.drives">Drives</T>} editing input={input("drives")}>{yesNoLabel(member.drives)}</InfoItem>
            <InfoItem label={<T id="staff.staff-summary.has-a-car">Has a car</T>} editing input={input("hasCar")}>{yesNoLabel(member.hasCar)}</InfoItem>
          </div>
        ) : (
          <dl className="employee-profile-grid staff-profile-readonly">
            <div><dt><T id="staff.staff-summary.staff-id">Staff ID</T></dt><dd title="Last digits of the phone number">{hiddenLabel(member.employeeId)}</dd></div>
            <div><dt><T id="staff.staff-summary.address">Address</T></dt><dd className="staff-address">{hiddenLabel(member.address)}</dd></div>
            <div><dt><T id="staff.staff-summary.drives">Drives</T></dt><dd>{yesNoLabel(member.drives)}</dd></div>
            <div><dt><T id="staff.staff-summary.has-a-car">Has a car</T></dt><dd>{yesNoLabel(member.hasCar)}</dd></div>
          </dl>
        )}
      </Section>
      </Block>
      <Block id="staff-proposal" name="Shown on proposals" w={6} h={12}>
        <ProposalBioCard member={member} manage={manage} own={own} draft={draft} set={set} onChanged={onChanged} />
      </Block>
      {member.notes !== null && (
        <Block id="staff-notes" name="Notes" w={6} h={10}>
        <Section title={<T id="staff.staff-notes.notes">Notes</T>}>
          {draft && input("notes") ? input("notes") : <p className="staff-notes">{member.notes || "—"}</p>}
        </Section>
        </Block>
      )}
    </PageGrid>
    </RecordEditing>
  );
}

// FLOW-513: the title and bio shown on proposals' "The Team" section. The Admin
// edits them in the page's Edit mode; the person edits their own here and
// submits them for Admin approval. Proposals use the live values until then.
function ProposalBioCard({ member, manage, own, draft, set, onChanged }: {
  member: StaffMember; manage: boolean; own: boolean; draft: Draft | null;
  set: <K extends keyof Draft>(key: K, value: Draft[K]) => void;
  onChanged: (member: StaffMember) => void;
}) {
  const pending = member.proposalRequest ?? null;
  const [title, setTitle] = useState(pending?.proposalTitle ?? member.proposalTitle);
  const [bio, setBio] = useState(pending?.proposalBio ?? member.proposalBio);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const titlePlaceholder = useCopy("staff.proposal-bio.title.placeholder", "e.g. Event Captain");
  const run = async (work: () => Promise<StaffMember>) => {
    setBusy(true); setError("");
    try { onChanged(await work()); } catch (cause) { setError((cause as Error).message); } finally { setBusy(false); }
  };
  const fields = (titleValue: string, bioValue: string, onTitle: (v: string) => void, onBio: (v: string) => void) => (
    <>
      <FormField label={<T id="staff.proposal-bio.title">Proposal title</T>}>
        <input aria-label="Proposal title" maxLength={100} placeholder={titlePlaceholder} data-copy-id="staff.proposal-bio.title.placeholder"
          value={titleValue} onChange={(event) => onTitle(event.target.value)} />
      </FormField>
      <FormField label={<T id="staff.proposal-bio.bio">Proposal bio</T>}>
        <textarea aria-label="Proposal bio" rows={5} maxLength={600} value={bioValue} onChange={(event) => onBio(event.target.value)} />
      </FormField>
    </>
  );
  return (
    <Section title={<T id="staff.proposal-bio.shown-on-proposals">Shown on proposals</T>}>
      <p className="settings-hint"><T id="staff.proposal-bio.hint">Both are optional. With neither, proposals show only the name.</T></p>
      {manage && draft ? fields(draft.proposalTitle, draft.proposalBio, (v) => set("proposalTitle", v), (v) => set("proposalBio", v)) : null}
      {own && !manage && (
        <form aria-label="Proposal title and bio" noValidate onSubmit={(event) => {
          event.preventDefault();
          void run(() => staffApi.requestProposalBio(member.id, { proposalTitle: title, proposalBio: bio }));
        }}>
          <ErrorText message={error} />
          {pending && (
            <p className="proposal-bio-pending" role="status">
              <span className="badge"><T id="staff.proposal-bio.waiting">Change waiting for Admin</T></span>{" "}
              <T id="staff.proposal-bio.sent" values={{ when: dateTimeLabel(pending.sentAt) }}>{"Sent {when}"}</T>{" "}
              <Button variant="outline" disabled={busy} onClick={() => void run(async () => {
                await approvalsApi.withdraw(pending.id);
                return staffApi.get(member.id);
              })}><T id="staff.proposal-bio.withdraw">Withdraw request</T></Button>
            </p>
          )}
          {fields(title, bio, setTitle, setBio)}
          <div className="form-actions">
            <Button type="submit" disabled={busy}><T id="staff.proposal-bio.submit">Submit for approval</T></Button>
          </div>
        </form>
      )}
      <div className="proposal-bio-live" aria-label="Live on proposals now">
        <h3><T id="staff.proposal-bio.live">Live on proposals now</T></h3>
        <p><strong>{member.name}</strong>{member.proposalTitle ? <> · {member.proposalTitle}</> : null}</p>
        {member.proposalBio && <p className="proposal-bio-text">{member.proposalBio}</p>}
      </div>
    </Section>
  );
}
