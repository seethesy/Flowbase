CREATE TABLE "event_salespeople" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"event_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "event_salespeople" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "event_salespeople" ADD CONSTRAINT "event_salespeople_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "event_salespeople_event_user_idx" ON "event_salespeople" USING btree ("event_id","user_id");--> statement-breakpoint
CREATE INDEX "event_salespeople_user_idx" ON "event_salespeople" USING btree ("user_id");