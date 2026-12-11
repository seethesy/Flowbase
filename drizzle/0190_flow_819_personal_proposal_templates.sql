ALTER TABLE "document_templates" ADD COLUMN "owner_id" uuid;--> statement-breakpoint
ALTER TABLE "document_templates" ADD COLUMN "source_template_id" uuid;--> statement-breakpoint
ALTER TABLE "document_templates" ADD CONSTRAINT "document_templates_source_template_id_document_templates_id_fk" FOREIGN KEY ("source_template_id") REFERENCES "public"."document_templates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_templates_owner_idx" ON "document_templates" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "document_templates_source_idx" ON "document_templates" USING btree ("source_template_id");--> statement-breakpoint
ALTER TABLE "document_templates" ADD CONSTRAINT "document_templates_personal_check" CHECK ("document_templates"."owner_id" is null or ("document_templates"."document_type" = 'proposal' and not "document_templates"."is_default"));