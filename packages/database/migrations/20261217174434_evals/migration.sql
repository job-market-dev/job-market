CREATE SCHEMA "evals";
--> statement-breakpoint
CREATE TABLE "evals"."configs" (
	"name" text PRIMARY KEY,
	"description" text DEFAULT '' NOT NULL,
	"settings" jsonb NOT NULL,
	"based_on" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "configs_name_check" CHECK ("name" ~ '^[a-z0-9][a-z0-9-]{0,62}$')
);
--> statement-breakpoint
CREATE TABLE "evals"."run_tasks" (
	"run_id" integer,
	"task" text,
	"issue" integer NOT NULL,
	"title" text NOT NULL,
	"instruction" text NOT NULL,
	"base_sha" text NOT NULL,
	"reference_sha" text NOT NULL,
	"reference_files" jsonb NOT NULL,
	CONSTRAINT "run_tasks_pkey" PRIMARY KEY("run_id","task")
);
--> statement-breakpoint
CREATE TABLE "evals"."runs" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "evals"."runs_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"goal" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"tasks" text[] NOT NULL,
	"repeats" integer NOT NULL,
	"configs" jsonb NOT NULL,
	"baseline_config" text,
	"github_run_url" text,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	CONSTRAINT "runs_status_check" CHECK ("status" IN ('queued', 'running', 'finished', 'failed')),
	CONSTRAINT "runs_repeats_check" CHECK ("repeats" BETWEEN 1 AND 10)
);
--> statement-breakpoint
CREATE TABLE "evals"."trials" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "evals"."trials_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"run_id" integer NOT NULL,
	"task" text NOT NULL,
	"config" text NOT NULL,
	"repeat" integer NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"verdict" text,
	"result" jsonb,
	"files" jsonb,
	"log" jsonb,
	"outputs" jsonb,
	"job_url" text,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	CONSTRAINT "trials_run_id_task_config_repeat_unique" UNIQUE("run_id","task","config","repeat"),
	CONSTRAINT "trials_status_check" CHECK ("status" IN ('queued', 'running', 'done')),
	CONSTRAINT "trials_verdict_check" CHECK ("verdict" IS NULL OR "verdict" IN ('passed', 'failed', 'error')),
	CONSTRAINT "trials_verdict_when_done_check" CHECK (("status" = 'done') = ("verdict" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX "runs_status_index" ON "evals"."runs" ("status");--> statement-breakpoint
ALTER TABLE "evals"."run_tasks" ADD CONSTRAINT "run_tasks_run_id_runs_id_fkey" FOREIGN KEY ("run_id") REFERENCES "evals"."runs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "evals"."trials" ADD CONSTRAINT "trials_run_id_runs_id_fkey" FOREIGN KEY ("run_id") REFERENCES "evals"."runs"("id") ON DELETE CASCADE;