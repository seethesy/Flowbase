import { useSearchParams } from "react-router-dom";
import { usePermissions } from "../../app/permissions";
import { T, useLiveEdit } from "../../app/copy";
import { PageHeader, Tabs } from "../../components/shared";
import { CompanyTab } from "./tabs/company";
import { StaffTab } from "./tabs/staff";
import { RecordsTab } from "./tabs/records";
import { HistoryTab } from "./tabs/history";
import { TemplatesTab } from "./tabs/templates";
import { NavigationTab } from "./tabs/navigation";
import "./settings.css";

const titles: Record<string, React.ReactNode> = {
  company: <T id="settings.settings-page.settings">Business settings</T>,
  staff: <T id="settings.staff.title">Staff and roles</T>,
  records: <T id="settings.records.title">Records</T>,
  templates: <T id="settings.templates.title">Templates</T>,
  history: <T id="settings.history.title">History</T>,
  navigation: <T id="settings.navigation.title">Navigation</T>,
};
export function SettingsPage() {
  const permissions = usePermissions();
  const manage = permissions.can("settings.manage");
  // FLOW-539: who may arrange the sidebar (the editor's Menu panel had the same rule).
  const arrange = useLiveEdit().canEditLayout;
  const [params, setParams] = useSearchParams();
  const views = [
    { view: "company", name: "Company", page: <CompanyTab /> },
    { view: "staff", name: "Staff", page: <StaffTab /> },
    ...(manage ? [
      { view: "records", name: "Records", page: <RecordsTab /> },
      // FLOW-515: structured proposal and BEO templates (Admin).
      { view: "templates", name: "Templates", page: <TemplatesTab /> },
      { view: "history", name: "History", page: <HistoryTab /> },
    ] : []),
    ...(arrange ? [{ view: "navigation", name: "Navigation", page: <NavigationTab /> }] : []),
  ];
  const current = views.find((entry) => entry.view === params.get("view")) ?? views[0];
  return <>
    <PageHeader pageKey={`settings.${current.view}`} title={titles[current.view]}
      subtitle={manage
        ? <T id="settings.settings-page.how-flowbase-works-for-the">How Flowbase works for the business. Changes apply without a deploy.</T>
        : <T id="settings.settings-page.how-flowbase-works-for-you">How Flowbase works for you.</T>} />
    <Tabs copyKey="settings.views" tabs={views.map((entry) => entry.name)} value={current.name}
      onChange={(name) => {
        const next = views.find((entry) => entry.name === name) ?? views[0];
        setParams(next === views[0] ? {} : { view: next.view });
      }} />
    <div id="record-panel" role="tabpanel" aria-label={current.name}>{current.page}</div>
  </>;
}
