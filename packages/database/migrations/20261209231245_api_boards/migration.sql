CREATE SCHEMA "api_boards";
--> statement-breakpoint
CREATE TABLE "api_boards"."boards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"provider" text NOT NULL,
	"url" text NOT NULL CONSTRAINT "boards_url_unique" UNIQUE,
	"name" text NOT NULL,
	"company_id" uuid NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"interval_minutes" integer DEFAULT 1440 NOT NULL,
	"next_run_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_fetched_at" timestamp with time zone,
	"last_success_at" timestamp with time zone,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "boards_url_check" CHECK ("url" = lower("url") AND "url" !~ '[?#]' AND "url" !~ '/$'),
	CONSTRAINT "boards_provider_check" CHECK ("provider" IN ('greenhouse', 'ashby')),
	CONSTRAINT "boards_interval_minutes_check" CHECK ("interval_minutes" >= 15),
	CONSTRAINT "boards_consecutive_failures_check" CHECK ("consecutive_failures" >= 0)
);
--> statement-breakpoint
CREATE TABLE "api_boards"."raw_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"board_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"url" text NOT NULL,
	"title" text NOT NULL,
	"locations" text[] DEFAULT '{}'::text[] NOT NULL,
	"workplace" text,
	"salary_min" numeric,
	"salary_max" numeric,
	"salary_currency" text,
	"salary_period" text,
	"content" text NOT NULL,
	"published_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone,
	"raw" jsonb NOT NULL,
	"content_hash" text NOT NULL,
	"closed_at" timestamp with time zone,
	"vacancy_id" uuid CONSTRAINT "raw_jobs_vacancy_id_unique" UNIQUE,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"processed_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "raw_jobs_board_id_external_id_unique" UNIQUE("board_id","external_id"),
	CONSTRAINT "raw_jobs_vacancy_id_check" CHECK ("vacancy_id" IS NULL OR "status" = 'done'),
	CONSTRAINT "raw_jobs_status_check" CHECK ("status" IN ('pending', 'done', 'failed')),
	CONSTRAINT "raw_jobs_workplace_check" CHECK ("workplace" IN ('remote', 'hybrid', 'onsite')),
	CONSTRAINT "raw_jobs_salary_period_check" CHECK ("salary_period" IN ('hour', 'day', 'week', 'month', 'year')),
	CONSTRAINT "raw_jobs_last_error_check" CHECK (("status" = 'failed') = ("last_error" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX "boards_next_run_at_index" ON "api_boards"."boards" ("next_run_at") WHERE "enabled";--> statement-breakpoint
CREATE INDEX "raw_jobs_pending_index" ON "api_boards"."raw_jobs" ("board_id") WHERE "status" = 'pending';--> statement-breakpoint
CREATE INDEX "raw_jobs_open_index" ON "api_boards"."raw_jobs" ("board_id") WHERE "closed_at" IS NULL;--> statement-breakpoint
ALTER TABLE "api_boards"."boards" ADD CONSTRAINT "boards_company_id_companies_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "api_boards"."raw_jobs" ADD CONSTRAINT "raw_jobs_board_id_boards_id_fkey" FOREIGN KEY ("board_id") REFERENCES "api_boards"."boards"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "api_boards"."raw_jobs" ADD CONSTRAINT "raw_jobs_vacancy_id_vacancies_id_fkey" FOREIGN KEY ("vacancy_id") REFERENCES "vacancies"("id") ON DELETE SET NULL;