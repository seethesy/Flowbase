ALTER TABLE "event_staff_slots" DROP CONSTRAINT "event_staff_slots_published_assignee_id_users_id_fk";
--> statement-breakpoint
DROP INDEX "event_staff_slots_published_idx";--> statement-breakpoint
ALTER TABLE "event_staff_slots" DROP COLUMN "published_assignee_id";--> statement-breakpoint
ALTER TABLE "event_staff_slots" DROP COLUMN "published_detail";