// Which blocks' content the Admin can change in live edit, and why not for the
// rest (FLOW-392). Every block on a page grid is one of:
// - a built-in card that lists records (builtinCards in shared/layout.ts): its
//   pencil opens the card builder;
// - a field card's block (recordPages), or a block holding one (blockParts):
//   its field boxes are edited on the card's grid;
// - a block holding layout-aware tables (blockParts, layoutTables): their
//   Columns editor;
// - fixed (fixedBlocks): its content can't be changed here, for the reason
//   given, which the block shows in live edit.
// tests/settings/layout-editability.test.ts fails for a block on a page in
// none of these, or a DataTable in neither layoutTables nor fixedTables.

export const fixedReasons = {
  notes: "It holds rich text, written on the record itself.",
  files: "It holds files, uploaded and managed on the record.",
  photos: "It shows photos, managed in their gallery.",
  planning: "It is planning or scheduling, worked out from other records.",
  report: "It is a report: each row adds up several records.",
  history: "It is a history, written as changes happen.",
  controls: "It holds filters, buttons or settings, not a list of records.",
  form: "It is a form or the page's own editor.",
  record: "It shows the record's own details, changed in the record's Edit mode.",
  beo: "It is part of the BEO, changed in the BEO's own editor.",
  mixed: "It mixes a list with its own controls, which a card can't hold.",
  "no-source": "It lists things the card builder has no source for yet.",
  placeholder: "It is a placeholder for a page still to come.",
} as const;
export type FixedReason = keyof typeof fixedReasons;
export const fixedReasonText = (reason: FixedReason) => `This card's content can't be changed here. ${fixedReasons[reason]}`;

// "<pageKey>/<blockId>": the layout-aware tables and field cards a block holds.
export const blockParts: Record<string, { tables?: string[]; fieldCards?: string[] }> = {
  "beos.list/list": { tables: ["beo-list.table"] },
  "calendar.page/events": { tables: ["events.event-table"] },
  "clients.list/list": { tables: ["clients.client-list"] },
  "documents.library/documents-table": { tables: ["documents.library"] },
  "documents.templates/documents-table": { tables: ["documents.library"] },
  "events.detail/event-details": { fieldCards: ["event-facts"] },
  "inventory.bar/list": { tables: ["inventory-lists.bar-list"] },
  "inventory.consumables/list": { tables: ["inventory-lists.ingredient-list"] },
  "inventory.list/list": { tables: ["inventory-lists.inventory-list"] },
  "inventory.order/order-lists": { tables: ["purchasing.table"] },
  "inventory.order/reorder-bar": { tables: ["inventory-order.reorder-bar"] },
  "inventory.order/reorder-kitchen": { tables: ["inventory-order.reorder-kitchen"] },
  "inventory.order/reorder-master": { tables: ["inventory-order.reorder-master"] },
  "kitchen.overview/menu-items": { tables: ["kitchen-overview.table"] },
  "leads.dashboard/by-channel-status": { tables: ["lead-dashboard.by-channel"] },
  "leads.dashboard/by-salesperson": { tables: ["lead-dashboard.by-salesperson"] },
  "leads.dashboard/by-source": { tables: ["lead-dashboard.by-source"] },
  "leads.inbox/lead-table": { tables: ["leads.inbox.table"] },
  "recipes.list/list": { tables: ["recipes.recipe-list"] },
  "reports.time/effort": { tables: ["time-tracking.by-event"] },
  "reports.time/proposals": { tables: ["time-tracking.by-proposal"] },
  "reports.time/workload": { tables: ["time-tracking.workload"] },
  // FLOW-444: the By date view.
  "reports.time/by-date": { tables: ["time-tracking.by-date"] },
  "sales.lost-events/table": { tables: ["events.event-table"] },
  "sales.overview/lead-table": { tables: ["leads.inbox.table"] },
  "sales.past-events/table": { tables: ["events.event-table"] },
  "settings.company/company": { fieldCards: ["company"] },
  "settings.company/defaults": { fieldCards: ["defaults"] },
  "settings.company/sms-settings": { fieldCards: ["sms-settings"] },
  "settings.staff/invite": { fieldCards: ["invite"] },
  "settings.staff/staff-access": { tables: ["settings.staff-access"] },
  "settings.records/ratio-defaults": { fieldCards: ["ratio-defaults"] },
  "settings.records/pull-list-buffer": { fieldCards: ["pull-list-buffer"] },
  "settings.records/locations": { tables: ["settings.locations"] },
  "settings.records/categories": { tables: ["settings.categories"] },
  "settings.records/imports": { tables: ["settings.import-log"] },
  "settings.history/deleted-records": { tables: ["settings.deleted-records"] },
  "settings.history/history": { tables: ["settings.settings-history"] },
  "sops.library/procedures": { tables: ["sops.library"] },
  "staff.list/list": { tables: ["staff.staff-directory"] },
  "staffing.schedule/all-shifts": { tables: ["staffing.schedule.all-shifts"] },
  "staffing.schedule/my-shifts": { tables: ["staffing.schedule.my-shifts"] },
  "staff.payroll/exceptions": { tables: ["payroll.exceptions"] },
  "staff.payroll/pay": { tables: ["payroll.pay"] },
  "tasks.all/list": { tables: ["tasks.all.table"] },
  "tasks.dashboard/all-tasks": { tables: ["tasks.dashboard.table"] },
  "tasks.dashboard/my-tasks": { tables: ["tasks.dashboard.table"] },
  "tasks.dashboard/needs-approval": { tables: ["tasks.dashboard.table"] },
  "tasks.dashboard/needs-delegation": { tables: ["tasks.dashboard.table"] },
  "tasks.dashboard/overseeing": { tables: ["tasks.dashboard.table"] },
  "vendors.list/list": { tables: ["vendors.vendor-list"] },
  "venues.list/list": { tables: ["venues.venue-list"] },
};

const fixed = (page: string, reason: FixedReason, blocks: string[]) =>
  Object.fromEntries(blocks.map((block) => [`${page}/${block}`, reason])) as Record<string, FixedReason>;

// "<pageKey>/<blockId>": blocks whose content can't be changed in live edit.
export const fixedBlocks: Record<string, FixedReason> = {
  ...fixed("approvals.queue", "no-source", ["queue"]),
  ...fixed("beos.list", "controls", ["filters"]),
  // FLOW-521: the structured BEO editor and the BEOs tab on Events and Documents.
  ...fixed("beo.structured", "beo", ["head", "notices", "sections"]),
  ...fixed("beos.library", "files", ["files"]),
  ...fixed("beos.library", "controls", ["filters"]),
  ...fixed("calendar.page", "planning", ["calendar"]),
  ...fixed("calendar.page", "controls", ["layers", "next-week", "this-week"]),
  ...fixed("clients.detail", "no-source", ["communications", "contacts"]),
  ...fixed("clients.detail", "files", ["files"]),
  ...fixed("documents.library", "controls", ["filters", "types"]),
  ...fixed("documents.templates", "controls", ["filters"]),
  ...fixed("events.activity", "history", ["history", "status-history"]),
  ...fixed("events.beo", "beo", ["changes", "drinks", "edit-notes", "equipment", "food-setup", "header", "layout", "notes", "photos", "setup-cleanup", "staff", "status", "summary", "timeline"]),
  ...fixed("events.closeout", "form", ["finish"]),
  ...fixed("events.closeout", "planning", ["pull-list"]),
  ...fixed("events.closeout", "no-source", ["sub-rentals"]),
  ...fixed("events.detail", "beo", ["beo"]),
  ...fixed("events.detail", "record", ["booking", "client", "closeout", "lead-contact", "lead-source", "lead-payload"]),
  // A lead is an Events record (FLOW-375): its cards on the Event page.
  ...fixed("events.detail", "form", ["lead-assignment"]),
  ...fixed("events.detail", "notes", ["lead-notes"]),
  // FLOW-429: the Event page's Notes card (Transportation and Internal, edited
  // in the page's Edit mode) and its Communication log.
  ...fixed("events.detail", "record", ["event-notes"]),
  ...fixed("events.detail", "history", ["communication-log"]),
  ...fixed("events.detail", "mixed", ["lead-duplicates"]),
  ...fixed("events.detail", "files", ["files"]),
  ...fixed("events.detail", "history", ["history"]),
  // FLOW-452: the Inventory section's cards, each its own block; FLOW-487 Drinks
  // and FLOW-489's three pull lists.
  ...fixed("events.detail", "planning", ["equipment-holds", "rental-requests", "consumable-needs", "drinks", "planning", "production", "rental-pull-list", "bar-pull-list", "misc-pull-list", "staff", "timeline", "trucks"]),
  ...fixed("events.detail", "no-source", ["kitchen-menu", "payments"]),
  ...fixed("events.payments", "no-source", ["received", "schedule", "suggestions"]),
  ...fixed("events.payments", "report", ["summary"]),
  ...fixed("events.preparation", "planning", ["progress", "review"]),
  ...fixed("events.staff", "report", ["breakdown"]),
  ...fixed("events.staff", "planning", ["leads", "shifts"]),
  ...fixed("events.timeline", "planning", ["suggestions", "timeline"]),
  ...fixed("events.trucks", "form", ["add-truck"]),
  ...fixed("events.trucks", "planning", ["assignments", "pull-lines"]),
  ...fixed("imports.detail", "form", ["columns"]),
  ...fixed("imports.detail", "files", ["file"]),
  ...fixed("imports.detail", "history", ["history"]),
  ...fixed("imports.detail", "report", ["results"]),
  ...fixed("imports.files", "files", ["files"]),
  ...fixed("imports.files", "form", ["review"]),
  ...fixed("imports.files", "report", ["summary"]),
  ...fixed("inventory.bar", "controls", ["filters"]),
  ...fixed("inventory.consumables", "controls", ["filters"]),
  ...fixed("inventory.count", "form", ["lines"]),
  ...fixed("inventory.count", "report", ["progress"]),
  ...fixed("inventory.detail", "history", ["cost-history", "movement-history"]),
  ...fixed("inventory.detail", "no-source", ["included-items", "purchasing", "task-templates"]),
  ...fixed("inventory.detail", "photos", ["photos"]),
  ...fixed("inventory.detail", "planning", ["planning"]),
  ...fixed("inventory.detail", "report", ["stock"]),
  ...fixed("inventory.detail", "form", ["associated-items"]),
  ...fixed("inventory.list", "controls", ["filters"]),
  ...fixed("inventory.order-detail", "no-source", ["vendors"]),
  ...fixed("inventory.order-lists", "form", ["builder"]),
  ...fixed("inventory.order-lists", "no-source", ["lists"]),
  ...fixed("inventory.photos", "controls", ["filters"]),
  ...fixed("inventory.photos", "photos", ["gallery"]),
  ...fixed("kitchen.menus", "controls", ["filters"]),
  ...fixed("kitchen.menus", "no-source", ["menus"]),
  ...fixed("kitchen.photos", "controls", ["filters"]),
  ...fixed("kitchen.photos", "photos", ["gallery"]),
  ...fixed("leads.contracts", "no-source", ["list"]),
  ...fixed("leads.dashboard", "controls", ["filters"]),
  ...fixed("leads.dashboard", "report", ["totals"]),
  ...fixed("leads.payment", "no-source", ["list"]),
  ...fixed("marketing.movies", "notes", ["notes"]),
  ...fixed("marketing.other-events", "notes", ["notes"]),
  ...fixed("marketing.overview", "notes", ["notes", "pinned-note"]),
  // Notes docs (FLOW-355/356): rich text, and the Notes tab's list and controls.
  ...fixed("documents.overview", "notes", ["pinned-note"]),
  ...fixed("staffing.schedule", "notes", ["pinned-note"]),
  ...fixed("notes.doc", "notes", ["note"]),
  ...fixed("notes.list", "mixed", ["notes-list"]),
  // Settings › Fields (FLOW-387): one Available toggle per field.
  ...fixed("marketing.photos", "controls", ["filters"]),
  ...fixed("marketing.photos", "photos", ["gallery"]),
  ...fixed("marketing.seo", "notes", ["notes"]),
  ...fixed("marketing.socials", "notes", ["notes"]),
  ...fixed("notifications.settings", "form", ["preferences"]),
  ...fixed("placeholder.page", "placeholder", ["content"]),
  ...fixed("production.overview", "planning", ["days", "readiness"]),
  ...fixed("production.overview", "controls", ["filters"]),
  // FLOW-419: the proposal page (its facts card is a field card).
  ...fixed("proposals.detail", "form", ["document", "workflow", "review"]),
  ...fixed("proposals.detail", "files", ["versions"]),
  ...fixed("proposals.detail", "history", ["history"]),
  // FLOW-401: the proposal document editor.
  ...fixed("proposals.editor", "form", ["document"]),
  // FLOW-515: Settings › Templates, the template list and the builder.
  ...fixed("settings.templates", "form", ["templates", "builder"]),
  // FLOW-448: one document's page: its file and its earlier versions.
  ...fixed("documents.detail", "files", ["preview"]),
  ...fixed("documents.detail", "history", ["history"]),
  ...fixed("proposals.library", "files", ["files"]),
  ...fixed("proposals.library", "controls", ["filters"]),
  ...fixed("recipes.client-book", "mixed", ["dishes"]),
  ...fixed("recipes.client-book", "controls", ["filters"]),
  ...fixed("recipes.detail", "record", ["dish", "tags"]),
  ...fixed("recipes.detail", "no-source", ["ingredients"]),
  ...fixed("recipes.detail", "form", ["associated-items"]),
  ...fixed("recipes.detail", "notes", ["method"]),
  ...fixed("recipes.detail", "photos", ["photos"]),
  ...fixed("recipes.detail", "controls", ["scale"]),
  ...fixed("recipes.list", "controls", ["filters"]),
  ...fixed("reports.operations", "controls", ["dates"]),
  ...fixed("reports.operations", "report", ["leads", "orders", "rentals", "time", "workload"]),
  ...fixed("reports.time", "controls", ["filters"]),
  ...fixed("sales.pricing", "no-source", ["price-list"]),
  ...fixed("sales.reports", "controls", ["actions"]),
  ...fixed("sales.reports", "report", ["booked-by-month", "pipeline", "win-rates"]),
  ...fixed("sales.time-tracking", "report", ["operations", "time"]),
  ...fixed("sales.tracker", "controls", ["actions", "filters", "views"]),
  ...fixed("sales.tracker", "report", ["table"]),
  ...fixed("settings.collector", "form", ["monitoring", "sites", "sms"]),
  ...fixed("settings.operations", "history", ["jobs", "receipts"]),
  ...fixed("settings.company", "controls", ["email-settings"]),
  ...fixed("settings.staff", "controls", ["roles", "areas", "cards", "navigation", "time-tracking"]),
  // FLOW-483 Event cards and FLOW-484 Drink packages: editors with their own controls.
  ...fixed("settings.records", "controls", ["lists", "fields", "event-cards", "drink-packages"]),
  ...fixed("settings.history", "controls", ["roles"]),
  // FLOW-539: Settings › Navigation, an editor with its own Save.
  ...fixed("settings.navigation", "controls", ["navigation"]),
  ...fixed("settings.usage", "report", ["current-usage", "limits"]),
  ...fixed("sops.detail", "files", ["attachments"]),
  ...fixed("sops.detail", "history", ["edit-history"]),
  ...fixed("sops.detail", "notes", ["procedure"]),
  ...fixed("sops.detail", "record", ["sop-header-facts"]),
  ...fixed("sops.library", "controls", ["search"]),
  ...fixed("staff.detail", "record", ["staff-details"]),
  ...fixed("staff.detail", "notes", ["staff-notes"]),
  ...fixed("staff.detail", "no-source", ["staff-positions"]),
  // FLOW-513: the proposal title and bio card, edited in Edit mode or sent for approval.
  ...fixed("staff.detail", "form", ["staff-proposal"]),
  ...fixed("staff.list", "controls", ["filters"]),
  ...fixed("tasks.all", "controls", ["filters"]),
  ...fixed("tasks.detail", "record", ["assignments", "checklist", "details"]),
  ...fixed("tasks.detail", "files", ["attachments"]),
  ...fixed("tasks.detail", "notes", ["comments", "notes"]),
  ...fixed("tasks.templates", "no-source", ["templates"]),
  ...fixed("vendors.detail", "no-source", ["vendor-contacts"]),
  ...fixed("venues.detail", "photos", ["aerial-images"]),
  ...fixed("venues.detail", "files", ["floor-plans"]),
  ...fixed("venues.detail", "no-source", ["venue-contacts"]),
};

// DataTables (copyKey or tableKey) that aren't layout-aware, with the reason.
export const fixedTables: Record<string, string> = {
  // FLOW-281: the legacy Proposals component is not routed.
  "proposals.proposals": "Not on a routed page.",
};

// Why a block's content can't be changed in live edit, or null when it can.
export function blockFixedReason(pageKey: string, blockId: string): FixedReason | null {
  return fixedBlocks[`${pageKey}/${blockId}`] ?? null;
}
