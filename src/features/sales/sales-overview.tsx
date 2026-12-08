import { Block, PageGrid } from "../../app/live-edit/page-grid";
import { usePermissions } from "../../app/permissions";
import { T } from "../../app/copy";
import { PageHeader } from "../../components/shared";
import { salesHeadingDefaultStatuses, salesHeadingStatuses } from "../../../shared/leads";
import { useLeadTable } from "../leads/lead-inbox";

// Sales › Overview (FLOW-328): every record past Pitching (FLOW-399). Lost is
// behind the status filter, hidden by default. It started as an empty page (FLOW-295),
// so cards an Admin placed around it stay. A role that opens this page through
// another Sales tab but can't read leads sees only those cards, or "Nothing
// here for your role" when there are none (FLOW-716).
export function SalesOverview() {
  const { can } = usePermissions();
  return (
    <>
      <PageHeader pageKey="sales.overview" title={<T id="heading-overview.sales.title">Sales overview</T>} eyebrow={<T id="heading-overview.sales.eyebrow">Sales</T>} />
      {can("leads.read") ? <SalesLeads /> : <PageGrid pageKey="sales.overview" withheld>{null}</PageGrid>}
    </>
  );
}

function SalesLeads() {
  const leads = useLeadTable({ heading: "sales", statuses: salesHeadingStatuses, shownByDefault: salesHeadingDefaultStatuses });
  return (
    <>
      <PageGrid pageKey="sales.overview">
        <Block id="lead-table" name="Leads table" h={24}>{leads.table}</Block>
      </PageGrid>
      {leads.overlays}
    </>
  );
}
