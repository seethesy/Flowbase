CREATE TABLE "client_salespeople" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"client_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "client_salespeople" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "client_salespeople" ADD CONSTRAINT "client_salespeople_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "client_salespeople_client_user_idx" ON "client_salespeople" USING btree ("client_id","user_id");--> statement-breakpoint
CREATE INDEX "client_salespeople_user_idx" ON "client_salespeople" USING btree ("user_id");