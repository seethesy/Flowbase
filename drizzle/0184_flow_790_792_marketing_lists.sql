CREATE TABLE "marketing_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"title" text NOT NULL,
	"placed" boolean DEFAULT false NOT NULL,
	"placed_on" date,
	"ordered_from" text DEFAULT '' NOT NULL,
	"tracking_number" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'not_placed' NOT NULL,
	"pickup_by_id" uuid,
	"pickup_date" date,
	"event_id" uuid,
	"cost_cents" integer,
	"notes" text DEFAULT '' NOT NULL,
	CONSTRAINT "marketing_orders_status_check" CHECK ("marketing_orders"."status" in ('not_placed', 'placed', 'ready', 'picked_up', 'canceled'))
);
--> statement-breakpoint
ALTER TABLE "marketing_orders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "notification_preferences" DROP CONSTRAINT "notification_preferences_type_check";--> statement-breakpoint
ALTER TABLE "notifications" DROP CONSTRAINT "notifications_type_check";--> statement-breakpoint
ALTER TABLE "vendors" DROP CONSTRAINT "vendors_type_check";--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "marketing" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "poster_attachment_id" uuid;--> statement-breakpoint
ALTER TABLE "vendors" ADD COLUMN "handles" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "vendors" ADD COLUMN "marketing_status" text DEFAULT 'potential' NOT NULL;--> statement-breakpoint
ALTER TABLE "marketing_orders" ADD CONSTRAINT "marketing_orders_pickup_by_id_users_id_fk" FOREIGN KEY ("pickup_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketing_orders" ADD CONSTRAINT "marketing_orders_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "marketing_orders_status_idx" ON "marketing_orders" USING btree ("status") WHERE "marketing_orders"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "marketing_orders_pickup_idx" ON "marketing_orders" USING btree ("pickup_by_id") WHERE "marketing_orders"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "marketing_orders_event_idx" ON "marketing_orders" USING btree ("event_id") WHERE "marketing_orders"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "events_marketing_idx" ON "events" USING btree ("starts_at") WHERE "events"."marketing" and "events"."archived_at" is null;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_type_check" CHECK ("notification_preferences"."type" in ('account_email_changed', 'task_assigned', 'task_claimed', 'task_due_soon', 'task_due', 'task_completed', 'lead_assigned', 'staff_assigned', 'staff_unassigned', 'approval_requested', 'approval_decided', 'inventory_conflict', 'production_alert', 'production_urgent', 'offline_reminder', 'proposal_approved', 'addendum_reminder', 'payment_due', 'payment_overdue', 'collector_failure', 'system_health', 'beo_changed', 'availability_conflict', 'announcement', 'pickup_assigned', 'pickup_ready'));--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_type_check" CHECK ("notifications"."type" in ('account_email_changed', 'task_assigned', 'task_claimed', 'task_due_soon', 'task_due', 'task_completed', 'lead_assigned', 'staff_assigned', 'staff_unassigned', 'approval_requested', 'approval_decided', 'inventory_conflict', 'production_alert', 'production_urgent', 'offline_reminder', 'proposal_approved', 'addendum_reminder', 'payment_due', 'payment_overdue', 'collector_failure', 'system_health', 'beo_changed', 'availability_conflict', 'announcement', 'pickup_assigned', 'pickup_ready'));--> statement-breakpoint
ALTER TABLE "vendors" ADD CONSTRAINT "vendors_marketing_status_check" CHECK ("vendors"."marketing_status" in ('potential', 'worked_with', 'not_a_fit'));--> statement-breakpoint
ALTER TABLE "vendors" ADD CONSTRAINT "vendors_type_check" CHECK ("vendors"."type" in ('food_distributor', 'beverage_distributor', 'rental_vendor', 'event_partner', 'photographer', 'videographer'));