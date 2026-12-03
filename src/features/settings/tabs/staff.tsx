import { Link } from "react-router-dom";
import { Block, PageGrid } from "../../../app/live-edit/page-grid";
import { Section } from "../../../components/shared";
import { usePermissions } from "../../../app/permissions";
import { T } from "../../../app/copy";
import { TimeTrackingSettings } from "../../staff/time-tracking";

export function StaffTab() {
  const canManageUsers = usePermissions().can("users.manage");
  return <PageGrid pageKey="settings.staff">
    <Block id="time-tracking" name="Time tracking" h={8}><TimeTrackingSettings /></Block>
    {canManageUsers && <Block id="staff-access" name="Staff access" h={4}>
      <Section title={<T id="settings.settings-page.staff-access">Staff access</T>} collapsible>
        <p className="settings-links">
          <Link to="/settings/users"><T id="settings.settings-page.manage-users">Manage users</T></Link> ·{" "}
          <Link to="/settings/permissions"><T id="settings.settings-page.roles-permissions">Roles & permissions</T></Link>
        </p>
      </Section>
    </Block>}
  </PageGrid>;
}
