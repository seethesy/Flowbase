CREATE TABLE "staff_usual_weeks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"user_id" uuid NOT NULL,
	"days" jsonb NOT NULL,
	"changed_by" uuid,
	"changed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "staff_usual_weeks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "notification_preferences" DROP CONSTRAINT "notification_preferences_type_check";--> statement-breakpoint
ALTER TABLE "notifications" DROP CONSTRAINT "notifications_type_check";--> statement-breakpoint
ALTER TABLE "staff_time_off" ADD COLUMN "start_time" text;--> statement-breakpoint
ALTER TABLE "staff_time_off" ADD COLUMN "end_time" text;--> statement-breakpoint
ALTER TABLE "staff_time_off" ADD COLUMN "changed_by" uuid;--> statement-breakpoint
ALTER TABLE "staff_time_off" ADD COLUMN "changed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "staff_usual_weeks" ADD CONSTRAINT "staff_usual_weeks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "staff_usual_weeks_user_idx" ON "staff_usual_weeks" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_type_check" CHECK ("notification_preferences"."type" in ('account_email_changed', 'task_assigned', 'task_claimed', 'task_due_soon', 'task_due', 'task_completed', 'lead_assigned', 'staff_assigned', 'staff_unassigned', 'approval_requested', 'approval_decided', 'inventory_conflict', 'production_alert', 'production_urgent', 'offline_reminder', 'proposal_approved', 'addendum_reminder', 'payment_due', 'payment_overdue', 'collector_failure', 'beo_changed', 'availability_conflict'));--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_type_check" CHECK ("notifications"."type" in ('account_email_changed', 'task_assigned', 'task_claimed', 'task_due_soon', 'task_due', 'task_completed', 'lead_assigned', 'staff_assigned', 'staff_unassigned', 'approval_requested', 'approval_decided', 'inventory_conflict', 'production_alert', 'production_urgent', 'offline_reminder', 'proposal_approved', 'addendum_reminder', 'payment_due', 'payment_overdue', 'collector_failure', 'beo_changed', 'availability_conflict'));--> statement-breakpoint
ALTER TABLE "staff_time_off" ADD CONSTRAINT "staff_time_off_hours_check" CHECK ("staff_time_off"."start_time" is null or "staff_time_off"."end_time" is null or "staff_time_off"."end_time" > "staff_time_off"."start_time");--> statement-breakpoint
-- FLOW-673: time off requests are gone. A request still waiting closes its
-- approval (it leaves Approvals; nobody is notified) ...
UPDATE "approval_requests" SET "status" = 'withdrawn', "comment" = 'Converted to an Unavailable entry', "decided_at" = now()
WHERE "subject_type" = 'staff_time_off' AND "status" = 'pending'
  AND "subject_id" IN (SELECT "id" FROM "staff_time_off" WHERE "kind" = 'request' AND "status" = 'pending' AND "archived_at" IS NULL);--> statement-breakpoint
-- ... and every waiting or approved request becomes an all-day Unavailable
-- entry for its dates, its reason as the note and the requester as who entered
-- it. Declined and withdrawn requests are left as they are.
UPDATE "staff_time_off" SET "kind" = 'unavailable', "status" = 'approved', "created_by" = "user_id"
WHERE "kind" = 'request' AND "status" IN ('pending', 'approved') AND "archived_at" IS NULL;
