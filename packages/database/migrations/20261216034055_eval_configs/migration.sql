CREATE TABLE "eval_configs" (
	"name" text PRIMARY KEY,
	"description" text NOT NULL,
	"model" text NOT NULL,
	"effort" text,
	"agents_md_root" text NOT NULL,
	"agents_md_packages" text NOT NULL,
	"skills" text NOT NULL,
	"allowed_tools" text[] NOT NULL,
	"prompt" text NOT NULL,
	"based_on" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "eval_configs_name_check" CHECK ("name" ~ '^[a-z0-9][a-z0-9-]*$'),
	CONSTRAINT "eval_configs_sources_check" CHECK ("agents_md_root" IN ('main', 'base', 'none') AND "agents_md_packages" IN ('main', 'base', 'none') AND "skills" IN ('main', 'base', 'none')),
	CONSTRAINT "eval_configs_prompt_check" CHECK ("prompt" LIKE '%{{issue}}%' AND "prompt" LIKE '%{{instruction}}%'),
	CONSTRAINT "eval_configs_allowed_tools_check" CHECK (cardinality("allowed_tools") > 0)
);
--> statement-breakpoint
ALTER TABLE "eval_configs" ADD CONSTRAINT "eval_configs_based_on_fkey" FOREIGN KEY ("based_on") REFERENCES "eval_configs"("name") ON DELETE RESTRICT;
