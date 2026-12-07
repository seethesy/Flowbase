import { T } from "./copy";

import { Block, PageGrid } from "./live-edit/page-grid";
import { lazy, Suspense } from "react";
import { LoadingIndicator } from "../components/shared/loading";
import {
  createHashRouter,
  Link,
  Navigate,
  useLocation,
  useParams,
} from "react-router-dom";
import { AppShell } from "../components/layout/AppShell";
import { arrangedGroups, useNavigationVersion } from "./navigation";
import { customTabPageKey } from "../../shared/navigation-layout";
import { RouteError } from "../components/RouteError";
import { keyHistoryEntry } from "./back-state";
const InvoicesPage = lazy(() => import("../features/sales/invoices/invoices").then((module) => ({ default: module.InvoicesPage })));
const InvoicePage = lazy(() => import("../features/sales/invoices/invoices").then((module) => ({ default: module.InvoicePage })));
const Dashboard = lazy(() =>
  import("../features/home/dashboard").then((module) => ({ default: module.Dashboard })),
);
const OperationsPage = lazy(() => import("../features/events/operations").then((module) => ({ default: module.OperationsPage })));
const ClientDetail = lazy(() =>
  import("../features/sales/clients").then((module) => ({ default: module.ClientDetail })),
);
const LeadInbox = lazy(() =>
  import("../features/leads/leads").then((module) => ({ default: module.LeadInbox })),
);
const ContractsPage = lazy(() => import("../features/leads/financial-lists").then((module) => ({ default: module.ContractsPage })));
const PaymentPage = lazy(() => import("../features/leads/financial-lists").then((module) => ({ default: module.PaymentPage })));
const LeadRedirect = lazy(() =>
  import("../features/leads/leads").then((module) => ({ default: module.LeadRedirect })),
);
const LeadDashboardPage = lazy(() =>
  import("../features/leads/lead-dashboard").then((module) => ({ default: module.LeadDashboardPage })),
);
const EventDetail = lazy(() =>
  import("../features/events/event-detail").then((module) => ({ default: module.EventDetail })),
);
const EventOperationsPage = lazy(() => import("../features/events/event-operations").then((module) => ({ default: module.EventOperationsPage })));
const EventBeoEditorPage = lazy(() =>
  import("../features/beo/event-beo").then((module) => ({ default: module.EventBeoEditorPage })),
);
// FLOW-612: the BEO's page, in the Proposal page's layout.
const BeoPage = lazy(() =>
  import("../features/beo/beo-page").then((module) => ({ default: module.BeoPage })),
);
const OfflineBeoList = lazy(() =>
  import("../features/beo/offline-beos").then((module) => ({ default: module.OfflineBeoList })),
);
const OfflineBeoPage = lazy(() =>
  import("../features/beo/offline-beos").then((module) => ({ default: module.OfflineBeoPage })),
);
const BeoPrint = lazy(() =>
  import("../features/beo/beo-print").then((module) => ({ default: module.BeoPrint })),
);
const VenueDetail = lazy(() =>
  import("../features/sales/venues").then((module) => ({ default: module.VenueDetail })),
);
const PrintSample = lazy(() =>
  import("../features/beo/print-sample").then((module) => ({ default: module.PrintSample })),
);
const ProposalEditorPage = lazy(() =>
  import("../features/sales/proposal-editor/proposal-editor").then((module) => ({ default: module.ProposalEditorPage })),
);
const ProposalPage = lazy(() =>
  import("../features/sales/proposal-page").then((module) => ({ default: module.ProposalPage })),
);
const ProposalLibrary = lazy(() =>
  import("../features/sales/proposal-library").then((module) => ({ default: module.ProposalLibrary })),
);
const PastEventsPage = lazy(() => import("../features/sales/sales-tabs").then((module) => ({ default: module.PastEventsPage })));
const SalesNetworkPage = lazy(() => import("../features/sales/sales-tabs").then((module) => ({ default: module.SalesNetworkPage })));
const SalesAnalyticsPage = lazy(() => import("../features/sales/sales-tabs").then((module) => ({ default: module.SalesAnalyticsPage })));
const SalesOverview = lazy(() => import("../features/sales/sales-overview").then((module) => ({ default: module.SalesOverview })));
const PricingPage = lazy(() => import("../features/sales/pricing").then((module) => ({ default: module.PricingPage })));
const SalesTimeTrackingPage = lazy(() => import("../features/sales/time-tracking-page").then((module) => ({ default: module.SalesTimeTrackingPage })));
const MarketingAnalytics = lazy(() => import("../features/home/heading-overview").then((module) => ({ default: module.MarketingAnalytics })));
const MarketingOverview = lazy(() => import("../features/home/heading-overview").then((module) => ({ default: module.MarketingOverview })));
const MarketingSocials = lazy(() => import("../features/home/heading-overview").then((module) => ({ default: module.MarketingSocials })));
const MarketingMovies = lazy(() => import("../features/home/heading-overview").then((module) => ({ default: module.MarketingMovies })));
const MarketingOtherEvents = lazy(() => import("../features/home/heading-overview").then((module) => ({ default: module.MarketingOtherEvents })));
const MarketingSeo = lazy(() => import("../features/home/heading-overview").then((module) => ({ default: module.MarketingSeo })));
const MarketingWebsite = lazy(() => import("../features/home/heading-overview").then((module) => ({ default: module.MarketingWebsite })));
const NotesListPage = lazy(() => import("../features/notes/notes-pages").then((module) => ({ default: module.NotesListPage })));
const NoteDocPage = lazy(() => import("../features/notes/notes-pages").then((module) => ({ default: module.NoteDocPage })));
const StaffingSchedulePage = lazy(() => import("../features/staff/schedule").then((module) => ({ default: module.StaffingSchedulePage })));
const DocumentsOverview = lazy(() => import("../features/home/heading-overview").then((module) => ({ default: module.DocumentsOverview })));
const SettingsPage = lazy(() =>
  import("../features/settings/settings").then((module) => ({ default: module.SettingsPage })),
);
const DocumentsPage = lazy(() => import("../features/documents/documents")
  .then((module) => ({ default: module.DocumentsPage })));
const TemplatesPage = lazy(() => import("../features/documents/documents")
  .then((module) => ({ default: module.TemplatesPage })));
// FLOW-448: one document's full page.
const DocumentPage = lazy(() => import("../features/documents/document-page")
  .then((module) => ({ default: module.DocumentPage })));
// Photo galleries (FLOW-271, FLOW-298).
const MarketingPhotosPage = lazy(() => import("../features/documents/photos").then((module) => ({ default: module.MarketingPhotosPage })));
const KitchenPhotosPage = lazy(() => import("../features/documents/photos").then((module) => ({ default: module.KitchenPhotosPage })));
const InventoryPhotosPage = lazy(() => import("../features/documents/photos").then((module) => ({ default: module.InventoryPhotosPage })));
const CollectorHealthPage = lazy(() => import("../features/home/collector-health")
  .then((module) => ({ default: module.CollectorHealthPage })));
const UsagePage = lazy(() => import("../features/settings/usage")
  .then((module) => ({ default: module.UsagePage })));
const StaffDetail = lazy(() =>
  import("../features/staff/staff").then((module) => ({ default: module.StaffDetail })),
);
const StaffDirectory = lazy(() =>
  import("../features/staff/staff").then((module) => ({ default: module.StaffDirectory })),
);
const PayrollPage = lazy(() =>
  import("../features/staff/payroll").then((module) => ({ default: module.PayrollPage })),
);
const StaffProfile = lazy(() =>
  import("../features/staff/staff").then((module) => ({ default: module.StaffProfile })),
);
const InventoryList = lazy(() =>
  import("../features/inventory/inventory").then((module) => ({ default: module.InventoryList })),
);
const OrderTab = lazy(() => import("../features/inventory/inventory-order").then((module) => ({ default: module.OrderTab })));
const OrderListDetail = lazy(() => import("../features/inventory/order-lists").then((module) => ({ default: module.OrderListDetail })));
const ApprovalQueue = lazy(() => import("../features/inventory/approval-queue").then((module) => ({ default: module.ApprovalQueue })));
const InventoryDetail = lazy(() =>
  import("../features/inventory/inventory").then((module) => ({ default: module.InventoryDetail })),
);
const IngredientList = lazy(() =>
  import("../features/inventory/inventory").then((module) => ({ default: module.IngredientList })),
);
const BarList = lazy(() =>
  import("../features/inventory/inventory").then((module) => ({ default: module.BarList })),
);
const CountMode = lazy(() =>
  import("../features/inventory/stock-counts").then((module) => ({ default: module.CountMode })),
);
const ProposalFileImport = lazy(() => import("../features/settings/file-imports").then((module) => ({ default: module.ProposalFileImport })));
const BeoFileImport = lazy(() => import("../features/settings/file-imports").then((module) => ({ default: module.BeoFileImport })));
const ImportPage = lazy(() => import("../features/settings/imports").then((module) => ({ default: module.ImportPage })));
const ImportLogPage = lazy(() => import("../features/settings/imports").then((module) => ({ default: module.ImportLogPage })));
const RecipeList = lazy(() => import("../features/kitchen/recipe-list").then((module) => ({ default: module.RecipeList })));
const RecipeDetail = lazy(() => import("../features/kitchen/recipe-detail").then((module) => ({ default: module.RecipeDetail })));
const ClientRecipeBook = lazy(() => import("../features/kitchen/recipe-books").then((module) => ({ default: module.ClientRecipeBook })));
const ClientRecipePrint = lazy(() => import("../features/kitchen/recipe-books").then((module) => ({ default: module.ClientRecipePrint })));
const KitchenOverviewPage = lazy(() => import("../features/kitchen/kitchen-overview").then((module) => ({ default: module.KitchenOverviewPage })));
const KitchenEventMenuPage = lazy(() => import("../features/kitchen/kitchen-event-menu").then((module) => ({ default: module.KitchenEventMenuPage })));
const KitchenEventMenuPrint = lazy(() => import("../features/kitchen/kitchen-event-menu").then((module) => ({ default: module.KitchenEventMenuPrint })));
const MenusPage = lazy(() => import("../features/kitchen/kitchen-screen").then((module) => ({ default: module.MenusPage })));
const KitchenRecipePrint = lazy(() => import("../features/kitchen/recipe-books").then((module) => ({ default: module.KitchenRecipePrint })));
import { Button, PageHeader, Section } from "../components/shared";
import { Leaf } from "lucide-react";
import { useAuth } from "./auth";
const NotificationSettings = lazy(() =>
  import("../features/home/notifications").then((module) => ({ default: module.NotificationSettings })),
);
// FullCalendar lives in this chunk only (FLOW-63).
const CalendarPage = lazy(() =>
  import("../features/events/calendar").then((module) => ({ default: module.CalendarPage })),
);
// FLOW-521 A1: the BEOs tab on Events and on Documents.
const BeoLibrary = lazy(() => import("../features/beo/beo-library").then((module) => ({ default: module.BeoLibrary })));
const BeoListPage = lazy(() =>
  import("../features/beo/beo-list").then((module) => ({ default: module.BeoListPage })),
);
const ProductionOverviewPage = lazy(() =>
  import("../features/events/production").then((module) => ({ default: module.ProductionOverviewPage })),
);
const TaskDetail = lazy(() =>
  import("../features/tasks/tasks").then((module) => ({ default: module.TaskDetail })),
);
const TaskDashboardPage = lazy(() =>
  import("../features/tasks/task-dashboard").then((module) => ({ default: module.TaskDashboardPage })),
);
const TaskList = lazy(() =>
  import("../features/tasks/task-lists").then((module) => ({ default: module.TaskList })),
);
const TaskTemplates = lazy(() =>
  import("../features/tasks/task-templates").then((module) => ({ default: module.TaskTemplates })),
);
const SopLibrary = lazy(() => import("../features/tasks/sops").then((module) => ({ default: module.SopLibrary })));
const SopDetail = lazy(() => import("../features/tasks/sops").then((module) => ({ default: module.SopDetail })));
const VendorList = lazy(() => import("../features/inventory/vendors").then((module) => ({ default: module.VendorList })));
const VendorDetail = lazy(() => import("../features/inventory/vendors").then((module) => ({ default: module.VendorDetail })));
function Placeholder() {
  return (
    <>
      <PageHeader pageKey="placeholder.page"
        title="Room to grow"
        subtitle="A peek at what comes next for your workspace."
      />
      <PageGrid pageKey="placeholder.page"><Block id="content" name="Page content" h={10}>
      <Section title="Not included in demo">
        <div className="placeholder-content">
          <Leaf size={40} />
          <h2>One step at a time.</h2>
          <p>
            This module is a placeholder in Flowbase v0.1. Explore Clients,
            proposals, and inventory to see the interactive prototype.
          </p>
          <Button asChild>
            <Link to="/">Back to overview</Link>
          </Button>
        </div>
      </Section>
      </Block></PageGrid>
    </>
  );
}
// An Admin's own tab (FLOW-405): a blank grid page they fill with cards, notes
// and tables in live edit, like an Overview page (FLOW-295). Its layout is
// saved under custom.<heading>.<tab>. A tab that doesn't exist (or no longer
// does) shows the not-found placeholder.
function CustomTabPage() {
  useNavigationVersion();
  const { group = "", tab = "" } = useParams();
  const heading = arrangedGroups(true).find((each) => each.copyId === group);
  const page = heading?.tabs.find((each) => each.copyId === tab && each.custom);
  if (!heading || !page) return <Placeholder />;
  return (
    <>
      <PageHeader pageKey={customTabPageKey(group, tab)} title={<T id={`page-header.custom.${group}.${tab}.title`}>{page.name}</T>} />
      <PageGrid pageKey={customTabPageKey(group, tab)}>{null}</PageGrid>
    </>
  );
}
function Profile() {
  const auth = useAuth();
  const user = auth?.user;
  return (
    <>
      <PageHeader pageKey="notifications.settings"
        title={user?.name ?? "Employee profile"}
        subtitle="Your profile and how Flowbase reaches you"
      />
      {user && <StaffProfile id={user.id} heading={false} />}
      {user && <NotificationSettings />}
      <Button onClick={() => void auth?.signOut()}>Sign out</Button>
    </>
  );
}
// An old address: keeps its record id and query. `view` picks the view of a page
// that now holds two former pages (FLOW-340, e.g. /venues → Sales › Network).
function LegacyRoute({ to, view }: { to: string; view?: string }) {
  const location = useLocation();
  const { id } = useParams();
  const search = new URLSearchParams(location.search);
  if (view) search.set("view", view);
  const query = search.toString();
  return (
    <Navigate
      replace
      to={`${to}${id ? `/${encodeURIComponent(id.replace(/^cus-/, "cli-"))}` : ""}${query ? `?${query}` : ""}`}
    />
  );
}
// OAuth restores the hash before this is called. Reuse the instance across
// StrictMode renders so only one browser-history listener is installed. The
// first entry gets its own key first, for Back's restored lists (FLOW-614).
let router: ReturnType<typeof createHashRouter> | undefined;
export const getRouter = () =>
  (router ??= (keyHistoryEntry(), createHashRouter([
    // Printable documents render without the app shell.
    { path: "/print/sample", element: <Suspense fallback={<LoadingIndicator label="Loading document…" />}><PrintSample /></Suspense>, errorElement: <RouteError /> },
    { path: "/print/recipes/client", element: <Suspense fallback={<LoadingIndicator label="Loading document…" />}><ClientRecipePrint /></Suspense>, errorElement: <RouteError /> },
    // Saved BEOs, read with no signal (FLOW-150): outside the app shell too.
    { path: "/offline", element: <Suspense fallback={<LoadingIndicator />}><OfflineBeoList /></Suspense>, errorElement: <RouteError /> },
    { path: "/offline/events/:id", element: <Suspense fallback={<LoadingIndicator />}><OfflineBeoPage /></Suspense>, errorElement: <RouteError /> },
    { path: "/print/events/:id/beo", element: <Suspense fallback={<LoadingIndicator label="Loading document…" />}><BeoPrint /></Suspense>, errorElement: <RouteError /> },
    // FLOW-621: a kitchen menu page's Print preview.
    { path: "/print/kitchen/events/:id", element: <Suspense fallback={<LoadingIndicator label="Loading document…" />}><KitchenEventMenuPrint /></Suspense>, errorElement: <RouteError /> },
    { path: "/print/recipes/:id", element: <Suspense fallback={<LoadingIndicator label="Loading document…" />}><KitchenRecipePrint /></Suspense>, errorElement: <RouteError /> },
    {
      element: <AppShell />,
      // A screen that fails to load, e.g. a chunk removed by a deploy (FLOW-325).
      errorElement: <RouteError />,
      children: [
        { path: "/", element: <Dashboard /> },
        { path: "/leads", element: <LeadInbox /> },
        { path: "/leads/contracts", element: <ContractsPage /> },
        { path: "/leads/payment", element: <PaymentPage /> },
        { path: "/leads/dashboard", element: <LeadDashboardPage /> },
        { path: "/leads/:id", element: <LeadRedirect /> },
        // FLOW-340: the Clients and Venues lists are Sales › Network, the Sales
        // tracker and its reports Sales › Analytics. Record pages stay put.
        { path: "/clients", element: <LegacyRoute to="/sales/network" /> },
        { path: "/clients/:id", element: <ClientDetail /> },
        { path: "/crm", element: <LegacyRoute to="/clients" /> },
        { path: "/crm/:id", element: <LegacyRoute to="/clients" /> },
        { path: "/customers", element: <LegacyRoute to="/clients" /> },
        { path: "/customers/:id", element: <LegacyRoute to="/clients" /> },
        { path: "/contracts", element: <LegacyRoute to="/sales" /> },
        { path: "/proposals", element: <ProposalLibrary /> },
        // FLOW-401: edit the proposal's current .docx and save it as a new version.
        { path: "/proposals/:id/edit", element: <ProposalEditorPage /> },
        // FLOW-419: every proposal opens its own page.
        { path: "/proposals/:id", element: <ProposalPage /> },
        // The headings' Overview tabs (FLOW-295).
        { path: "/sales/overview", element: <SalesOverview /> },
        { path: "/marketing/overview", element: <MarketingOverview /> },
        // Marketing's working areas (FLOW-341), empty until the Admin adds cards.
        { path: "/marketing/socials", element: <MarketingSocials /> },
        { path: "/marketing/movies", element: <MarketingMovies /> },
        { path: "/marketing/other-events", element: <MarketingOtherEvents /> },
        { path: "/marketing/seo", element: <MarketingSeo /> },
        { path: "/marketing/website", element: <MarketingWebsite /> },
        { path: "/marketing/analytics", element: <MarketingAnalytics /> },
        { path: "/documents/overview", element: <DocumentsOverview /> },
        { path: "/reports/overview", element: <Navigate to="/sales/time-tracking" replace /> },
        { path: "/sales", element: <LegacyRoute to="/sales/analytics" /> },
        { path: "/sales/reports", element: <LegacyRoute to="/sales/analytics" view="reports" /> },
        { path: "/sales/past-events", element: <PastEventsPage /> },
        { path: "/sales/invoices", element: <InvoicesPage /> },
        { path: "/sales/invoices/:id", element: <InvoicePage /> },
        { path: "/sales/network", element: <SalesNetworkPage /> },
        { path: "/sales/analytics", element: <SalesAnalyticsPage /> },
        { path: "/sales/pricing", element: <PricingPage /> },
        { path: "/sales/time-tracking", element: <SalesTimeTrackingPage /> },
        { path: "/inventory", element: <InventoryList /> },
        // FLOW-292: ordering is Inventory › Order. Purchasing, the order lists'
        // old address, Low stock and Kitchen orders land there.
        { path: "/inventory/order", element: <OrderTab /> },
        { path: "/inventory/orders", element: <Navigate to="/inventory/order" replace /> },
        { path: "/purchasing", element: <Navigate to="/inventory/order" replace /> },
        { path: "/inventory/low-stock", element: <Navigate to="/inventory/order" replace /> },
        { path: "/kitchen/orders", element: <Navigate to="/inventory/order#kitchen" replace /> },
        { path: "/inventory/orders/:id", element: <OrderListDetail /> },
        { path: "/approvals", element: <ApprovalQueue /> },
        // FLOW-291: Ingredients live only under Kitchen; the removed Master
        // sheet, Supplies and Counts pages land on the Inventory tab, Sections on
        // Settings › Locations.
        { path: "/kitchen/ingredients", element: <IngredientList /> },
        { path: "/inventory/ingredients", element: <Navigate to="/kitchen/ingredients" replace /> },
        { path: "/inventory/bar", element: <BarList /> },
        { path: "/inventory/master", element: <Navigate to="/inventory" replace /> },
        { path: "/inventory/supplies", element: <Navigate to="/inventory" replace /> },
        { path: "/inventory/counts", element: <Navigate to="/inventory" replace /> },
        { path: "/inventory/counts/:id", element: <CountMode /> },
        { path: "/inventory/sections", element: <Navigate to="/settings?view=inventory" replace /> },
        { path: "/inventory/:id", element: <InventoryDetail /> },
        { path: "/recipes", element: <RecipeList /> },
        { path: "/kitchen/overview", element: <KitchenOverviewPage /> },
        { path: "/kitchen/events/:id", element: <KitchenEventMenuPage /> },
        { path: "/kitchen/menus", element: <MenusPage /> },
        { path: "/recipes/client", element: <ClientRecipeBook /> },
        { path: "/recipes/:id", element: <RecipeDetail /> },
        // Events › Overview (FLOW-294): the calendar with its events table. The
        // old Calendar tab, the removed Day-of board and the retired events
        // list (/events, FLOW-349) land here, keeping their ?date= and filters.
        { path: "/events", element: <LegacyRoute to="/events/overview" /> },
        { path: "/events/overview", element: <CalendarPage /> },
        { path: "/events/:id", element: <EventDetail /> },
        { path: "/events/:id/operations", element: <EventOperationsPage /> },
        { path: "/events/:id/beo/:beoId", element: <BeoPage /> },
        { path: "/events/:id/beo/:beoId/edit", element: <EventBeoEditorPage /> },
        { path: "/calendar", element: <LegacyRoute to="/events/overview" /> },
        { path: "/beos", element: <BeoListPage /> },
        { path: "/events/beos", element: <BeoLibrary /> },
        { path: "/day-of", element: <LegacyRoute to="/events/overview" /> },
        { path: "/production", element: <ProductionOverviewPage /> },
        { path: "/venues", element: <LegacyRoute to="/sales/network" view="venues" /> },
        { path: "/venues/:id", element: <VenueDetail /> },
        { path: "/vendors", element: <VendorList /> },
        { path: "/vendors/:id", element: <VendorDetail /> },
        { path: "/staff", element: <StaffDirectory /> },
        { path: "/staff/:id", element: <StaffDetail /> },
        // My shifts, All shifts (FLOW-410) and the pinned Notes card (FLOW-355).
        { path: "/staffing/schedule", element: <StaffingSchedulePage /> },
        // Notes tabs and a notes doc's page (FLOW-355/356).
        { path: "/staffing/notes", element: <NotesListPage heading="staffing" /> },
        { path: "/marketing/notes", element: <NotesListPage heading="marketing" /> },
        { path: "/documents/notes", element: <NotesListPage heading="documents" /> },
        { path: "/notes/:id", element: <NoteDocPage /> },
        // Payroll (FLOW-270): Admin and Technical; the API refuses everyone else.
        { path: "/staffing/payroll", element: <PayrollPage /> },
        { path: "/marketing", element: <MarketingPhotosPage /> },
        { path: "/kitchen/photos", element: <KitchenPhotosPage /> },
        { path: "/inventory/photos", element: <InventoryPhotosPage /> },
        { path: "/documents", element: <DocumentsPage /> },
        { path: "/documents/templates", element: <TemplatesPage /> },
        { path: "/documents/beos", element: <BeoLibrary /> },
        { path: "/documents/:id", element: <DocumentPage /> },
        { path: "/profile", element: <Profile /> },
        { path: "/tasks", element: <TaskDashboardPage /> },
        { path: "/tasks/all", element: <TaskList /> },
        { path: "/tasks/templates", element: <TaskTemplates /> },
        { path: "/tasks/:id", element: <TaskDetail /> },
        { path: "/sops", element: <SopLibrary /> },
        { path: "/sops/:id", element: <SopDetail /> },
        { path: "/reports", element: <Navigate to="/sales/time-tracking" replace /> },
        { path: "/reports/operations", element: <Navigate to="/sales/time-tracking" replace /> },
        // Imports left the Inventory heading for Settings (FLOW-290/291); its
        // list is the Imports tab's card since FLOW-626 (FLOW-472 put it on
        // Records), and old /imports links land there.
        { path: "/settings/imports", element: <Navigate to="/settings?view=imports" replace /> },
        { path: "/settings/imports/files/proposals", element: <ProposalFileImport /> },
        { path: "/settings/imports/files/beos", element: <BeoFileImport /> },
        // FLOW-614: one import's page, with its record.
        { path: "/settings/imports/log/:id", element: <ImportLogPage /> },
        { path: "/settings/imports/:module", element: <ImportPage /> },
        { path: "/imports", element: <Navigate to="/settings?view=imports" replace /> },
        { path: "/imports/:id", element: <LegacyRoute to="/settings/imports" /> },
        { path: "/settings", element: <SettingsPage /> },
        // FLOW-471/472/475: former Settings pages, now cards on its tabs
        // (FLOW-626: the tab that holds each card).
        { path: "/settings/fields", element: <Navigate to="/settings?view=events" replace /> },
        ...["/settings/inventory-categories", "/settings/locations"].map((path) => ({
          path, element: <Navigate to="/settings?view=inventory" replace />,
        })),
        ...["/settings/users", "/settings/permissions"].map((path) => ({
          path, element: <Navigate to="/settings?view=staff" replace />,
        })),
        { path: "/settings/archived", element: <Navigate to="/settings?view=history" replace /> },
        { path: "/settings/collector", element: <CollectorHealthPage /> },
        { path: "/settings/usage", element: <UsagePage /> },
        { path: "/settings/operations", element: <OperationsPage /> },
        // FLOW-405: the Admin's own tabs.
        { path: "/:group/p/:tab", element: <CustomTabPage /> },
        ...["help", "*"].map((path) => ({
          path,
          element: <Placeholder />,
        })),
      ],
    },
  ])));
