CREATE TABLE "invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"event_id" uuid NOT NULL,
	"number" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"amount_total" integer NOT NULL,
	"balance_due" integer NOT NULL,
	"method" text,
	"sent_at" timestamp with time zone,
	"paid_at" timestamp with time zone,
	"square_invoice_id" text,
	"document_id" uuid NOT NULL,
	"needs_lines" boolean DEFAULT false NOT NULL,
	"content" jsonb NOT NULL,
	"template" jsonb NOT NULL,
	"company" jsonb NOT NULL,
	"event_title" text NOT NULL,
	"event_date" date NOT NULL,
	"client_name" text NOT NULL,
	"recipient" text NOT NULL,
	CONSTRAINT "invoices_event_id_unique" UNIQUE("event_id"),
	CONSTRAINT "invoices_number_unique" UNIQUE("number"),
	CONSTRAINT "invoices_status_check" CHECK ("invoices"."status" in ('pending', 'sent', 'paid')),
	CONSTRAINT "invoices_method_check" CHECK ("invoices"."method" in ('card', 'zelle', 'ach', 'wire', 'check', 'cash')),
	CONSTRAINT "invoices_amount_nonnegative" CHECK ("invoices"."amount_total" >= 0 and "invoices"."balance_due" >= 0)
);
--> statement-breakpoint
ALTER TABLE "invoices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "document_templates" DROP CONSTRAINT "document_templates_document_type_check";--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_templates" ADD CONSTRAINT "document_templates_document_type_check" CHECK ("document_templates"."document_type" in ('proposal', 'beo', 'invoice'));