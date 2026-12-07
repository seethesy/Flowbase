CREATE TABLE "backup_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"run_id" uuid NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone NOT NULL,
	"status" text NOT NULL,
	"dump_bytes" bigint DEFAULT 0 NOT NULL,
	"restore" text NOT NULL,
	"tables" integer,
	"expected_tables" integer,
	"migrations" integer,
	"expected_migrations" integer,
	"files_copied" integer DEFAULT 0 NOT NULL,
	"files_failed" integer DEFAULT 0 NOT NULL,
	"error" text DEFAULT '' NOT NULL,
	CONSTRAINT "backup_runs_run_id_unique" UNIQUE("run_id"),
	CONSTRAINT "backup_runs_status_check" CHECK ("backup_runs"."status" in ('passed', 'failed')),
	CONSTRAINT "backup_runs_restore_check" CHECK ("backup_runs"."restore" in ('passed', 'failed', 'skipped'))
);
--> statement-breakpoint
ALTER TABLE "backup_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "backup_runs_finished_idx" ON "backup_runs" USING btree ("finished_at");