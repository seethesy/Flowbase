ALTER TABLE "deletions" DROP CONSTRAINT "deletions_entity_type_check";--> statement-breakpoint
ALTER TABLE "deletions" ADD COLUMN "purged_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "deletions" ADD COLUMN "purged_by" uuid;--> statement-breakpoint
ALTER TABLE "deletions" ADD CONSTRAINT "deletions_entity_type_check" CHECK ("deletions"."entity_type" in ('lead', 'client', 'venue', 'event', 'vendor', 'inventory_item', 'recipe', 'staff_member', 'sop', 'beo', 'order_list', 'proposal'));