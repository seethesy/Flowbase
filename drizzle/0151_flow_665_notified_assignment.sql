ALTER TABLE "event_staff_slots" ADD COLUMN "notified_assignee_id" uuid;--> statement-breakpoint
ALTER TABLE "event_staff_slots" ADD COLUMN "notified_detail" jsonb;--> statement-breakpoint
ALTER TABLE "event_staff_slots" ADD CONSTRAINT "event_staff_slots_notified_assignee_id_users_id_fk" FOREIGN KEY ("notified_assignee_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "event_staff_slots_notified_idx" ON "event_staff_slots" USING btree ("notified_assignee_id");