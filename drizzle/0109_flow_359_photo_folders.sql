CREATE TABLE "photo_folders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"name" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "photo_folders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "attachments" ADD COLUMN "photo_folder_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "photo_folders_name_idx" ON "photo_folders" USING btree ("name");--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_photo_folder_id_photo_folders_id_fk" FOREIGN KEY ("photo_folder_id") REFERENCES "public"."photo_folders"("id") ON DELETE no action ON UPDATE no action;