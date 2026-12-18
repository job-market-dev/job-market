CREATE TABLE "api_boards"."board_polls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"board_id" uuid NOT NULL,
	"status" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone NOT NULL,
	"fetched" integer,
	"inserted" integer,
	"changed" integer,
	"closed" integer,
	"queued" integer,
	"error" text,
	CONSTRAINT "board_polls_status_check" CHECK ("status" IN ('ok', 'failed')),
	CONSTRAINT "board_polls_error_check" CHECK (("status" = 'failed') = ("error" IS NOT NULL)),
	CONSTRAINT "board_polls_counts_check" CHECK (num_nonnulls("fetched", "inserted", "changed", "closed", "queued") = CASE "status" WHEN 'ok' THEN 5 ELSE 0 END)
);
--> statement-breakpoint
CREATE INDEX "board_polls_board_id_started_at_index" ON "api_boards"."board_polls" ("board_id","started_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "api_boards"."board_polls" ADD CONSTRAINT "board_polls_board_id_boards_id_fkey" FOREIGN KEY ("board_id") REFERENCES "api_boards"."boards"("id") ON DELETE RESTRICT;