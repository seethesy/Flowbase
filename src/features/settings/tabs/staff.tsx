import { Block, PageGrid } from "../../../app/live-edit/page-grid";
import { usePermissions } from "../../../app/permissions";
import {
  AreaPermissionsCard,
  CardVisibilityCard,
  NavigationVisibilityCard,
  PermissionsEditor,
  RolesCard,
  useCanEditPermissions,
} from "../../../app/roles-permissions";
import { TimeTrackingSettings } from "../../staff/time-tracking";
import { InviteUserCard, StaffAccessCard } from "../users";

// Settings › Staff (FLOW-471): people and access as cards. The Users page's
// two cards (users.manage) and the Roles & permissions cards (Admin), which
// share one draft and Save bar, then Time tracking, which everyone sees.
export function StaffTab() {
  const canManageUsers = usePermissions().can("users.manage");
  const canEditPermissions = useCanEditPermissions();
  return <PermissionsEditor>
    <PageGrid pageKey="settings.staff">
      {canManageUsers && <Block id="invite" name="Invite a user" h={8}><InviteUserCard /></Block>}
      {canManageUsers && <Block id="staff-access" name="Staff access" h={24}><StaffAccessCard /></Block>}
      {canEditPermissions && <Block id="roles" name="Roles" h={12}><RolesCard /></Block>}
      {canEditPermissions && <Block id="areas" name="Area permissions" h={24}><AreaPermissionsCard /></Block>}
      {canEditPermissions && <Block id="cards" name="Card visibility" h={16}><CardVisibilityCard /></Block>}
      {canEditPermissions && <Block id="navigation" name="Navigation visibility" h={24}><NavigationVisibilityCard /></Block>}
      <Block id="time-tracking" name="Time tracking" h={8}><TimeTrackingSettings /></Block>
    </PageGrid>
  </PermissionsEditor>;
}
