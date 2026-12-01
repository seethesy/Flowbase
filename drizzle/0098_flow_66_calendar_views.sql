CREATE TABLE "calendar_views" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"user_id" uuid,
	"role" text,
	"filter" jsonb NOT NULL,
	CONSTRAINT "calendar_views_owner_check" CHECK (num_nonnulls("calendar_views"."user_id", "calendar_views"."role") = 1),
	CONSTRAINT "calendar_views_role_check" CHECK ("calendar_views"."role" in ('admin', 'technical', 'sales_manager', 'salesperson', 'kitchen_lead', 'kitchen_staff', 'staff', 'part_time_staff', 'marketing'))
);
--> statement-breakpoint
ALTER TABLE "calendar_views" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "calendar_views" ADD CONSTRAINT "calendar_views_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "calendar_views_user_idx" ON "calendar_views" USING btree ("user_id") WHERE "calendar_views"."archived_at" is null and "calendar_views"."user_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "calendar_views_role_idx" ON "calendar_views" USING btree ("role") WHERE "calendar_views"."archived_at" is null and "calendar_views"."role" is not null;