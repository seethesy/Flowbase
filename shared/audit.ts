import { z } from "zod";

export const historyEntrySchema = z.object({
  id: z.uuid(),
  action: z.enum(["create", "update", "archive", "restore"]),
  actorId: z.uuid().nullable(),
  actorName: z.string().nullable().optional(),
  at: z.iso.datetime(),
  changes: z.record(
    z.string(),
    z.object({ before: z.unknown(), after: z.unknown() }),
  ),
});
// Record history (FLOW-41), returned by GET /api/{clients,venues,events}/<id>/history,
// GET /api/inventory/items/<id>/history, GET /api/leads/<id>/history (FLOW-185),
// GET /api/recipes/<id>/history (FLOW-93) and GET /api/vendors/<id>/history
// (FLOW-84).
export type AuditEntity =
  | "client"
  | "venue"
  | "event"
  // The event's staff roster (FLOW-140).
  | "event_shift"
  | "event_staff_slot"
  // Staff availability (FLOW-619, FLOW-673): Unavailable entries and the usual week.
  | "staff_time_off"
  | "staff_usual_week"
  // Staff skills (FLOW-805): categories, skills, a person's skills, and a
  // position's suggested skills (FLOW-806).
  | "skill_category"
  | "skill"
  | "staff_skill"
  | "position_skills"
  // The event timeline (FLOW-126), its payment schedule and the payments
  // recorded against it (FLOW-131).
  | "event_timeline_entry"
  | "payment_schedule_item"
  | "payment"
  | "invoice"
  | "user"
  // Staff pay and per-event / per-project pay exceptions (FLOW-270).
  | "staff_pay"
  | "staff_pay_exception"
  | "sop"
  // A BEO deleted from the BEOs tab and restored (FLOW-288).
  | "beo"
  // An order list deleted from the Purchasing tab and restored (FLOW-300).
  | "order_list"
  | "setting"
  | "list_value"
  | "recipe"
  | "inventory_item"
  | "inventory_section"
  // The vendor directory (FLOW-84).
  | "vendor"
  | "lead"
  // Saved page layouts (FLOW-253): save and reset.
  | "ui_layout"
  // The roles and permissions matrix (FLOW-269): one row per save, before and after.
  | "role_permissions"
  // Which roles see each sidebar heading and tab (FLOW-284): one row per save.
  | "role_nav_hidden"
  // Stored roles (FLOW-393): created, renamed, archived and restored.
  | "role"
  // Which registry fields each record type offers (FLOW-387): one row per save.
  | "field_availability"
  // Notes docs (FLOW-355): created, edited, archived, restored, pinned.
  | "notes_doc"
  // Sales › Pricing's price list (FLOW-329).
  | "price_list_item"
  // Settings › Records › Drink packages (FLOW-484).
  | "drink_package"
  // Settings › Templates (FLOW-515): created, draft saved, published, made default.
  | "document_template"
  // Settings › Templates › Email templates (FLOW-807): created, edited, deleted.
  | "email_template"
  // Proposals and their stage changes and versions (FLOW-122/123).
  | "proposal"
  | "contract"
  | "addendum"
  // One create row per stock movement (FLOW-168).
  | "stock_movement"
  // Tasks and their comments (FLOW-58); checklist changes are task updates.
  | "task"
  | "task_comment"
  // Task templates and their items (FLOW-62).
  | "task_template"
  // Approval requests (FLOW-44): created, then decided or withdrawn.
  | "approval_request"
  // Equipment holds, their conflicts and resolutions (FLOW-76, FLOW-77), and
  // the consumables an event needs (FLOW-85).
  | "reservation"
  | "reservation_conflict"
  | "event_requirements"
  // Vendor orders recorded from an approved order list and their deliveries
  // (FLOW-87, FLOW-88).
  | "vendor_order"
  // The pull list and its lines (FLOW-134), the kitchen menu and its lines
  // (FLOW-137), and an event's planning run (FLOW-133).
  | "pull_list"
  | "pull_list_line"
  | "kitchen_menu"
  | "kitchen_menu_line"
  | "event_planning"
  | "truck"
  | "truck_assignment"
  // Marketing's Canva design links (FLOW-781) and UPS orders (FLOW-792).
  | "canva_design"
  | "marketing_order"
  // Influencers (FLOW-782), their event tags and posts (FLOW-784).
  | "influencer"
  | "event_influencer"
  | "influencer_post";
export type HistoryEntry = {
  id: string;
  action: "create" | "update" | "archive" | "restore";
  // The user who made the change; null when the system made it.
  actorId: string | null;
  actorName?: string | null;
  at: string;
  // Changed fields by their API name, with only what the caller may see.
  changes: Record<string, { before: unknown; after: unknown }>;
};
