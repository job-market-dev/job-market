ALTER TABLE "api_boards"."raw_jobs" RENAME TO "provider_vacancies";--> statement-breakpoint
ALTER TABLE "api_boards"."provider_vacancies" RENAME CONSTRAINT "raw_jobs_vacancy_id_check" TO "provider_vacancies_vacancy_id_check";--> statement-breakpoint
ALTER TABLE "api_boards"."provider_vacancies" RENAME CONSTRAINT "raw_jobs_status_check" TO "provider_vacancies_status_check";--> statement-breakpoint
ALTER TABLE "api_boards"."provider_vacancies" RENAME CONSTRAINT "raw_jobs_workplace_check" TO "provider_vacancies_workplace_check";--> statement-breakpoint
ALTER TABLE "api_boards"."provider_vacancies" RENAME CONSTRAINT "raw_jobs_salary_period_check" TO "provider_vacancies_salary_period_check";--> statement-breakpoint
ALTER TABLE "api_boards"."provider_vacancies" RENAME CONSTRAINT "raw_jobs_last_error_check" TO "provider_vacancies_last_error_check";--> statement-breakpoint
ALTER INDEX "api_boards"."raw_jobs_pending_index" RENAME TO "provider_vacancies_pending_index";--> statement-breakpoint
ALTER INDEX "api_boards"."raw_jobs_open_index" RENAME TO "provider_vacancies_open_index";--> statement-breakpoint
ALTER TABLE "api_boards"."provider_vacancies" RENAME CONSTRAINT "raw_jobs_board_id_external_id_unique" TO "provider_vacancies_board_id_external_id_unique";--> statement-breakpoint
ALTER TABLE "api_boards"."provider_vacancies" RENAME CONSTRAINT "raw_jobs_vacancy_id_unique" TO "provider_vacancies_vacancy_id_unique";--> statement-breakpoint
ALTER TABLE "api_boards"."provider_vacancies" RENAME CONSTRAINT "raw_jobs_pkey" TO "provider_vacancies_pkey";--> statement-breakpoint
ALTER TABLE "api_boards"."provider_vacancies" RENAME CONSTRAINT "raw_jobs_board_id_boards_id_fkey" TO "provider_vacancies_board_id_boards_id_fkey";--> statement-breakpoint
ALTER TABLE "api_boards"."provider_vacancies" RENAME CONSTRAINT "raw_jobs_vacancy_id_vacancies_id_fkey" TO "provider_vacancies_vacancy_id_vacancies_id_fkey";
