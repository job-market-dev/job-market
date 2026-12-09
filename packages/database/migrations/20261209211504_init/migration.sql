CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE TABLE "geo_aliases" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "geo_aliases_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"normalized" text NOT NULL,
	"alias" text NOT NULL,
	"lang" text,
	"source" text NOT NULL,
	"country_code" char(2),
	"region_code" text,
	"city_id" integer,
	CONSTRAINT "geo_aliases_source_normalized_place_unique" UNIQUE NULLS NOT DISTINCT("source","normalized","country_code","region_code","city_id"),
	CONSTRAINT "geo_aliases_one_place_check" CHECK (num_nonnulls("country_code", "region_code", "city_id") = 1),
	CONSTRAINT "geo_aliases_source_check" CHECK ("source" IN ('geonames', 'manual')),
	CONSTRAINT "geo_aliases_region_manual_check" CHECK ("source" = 'manual' OR "region_code" IS NULL)
);
--> statement-breakpoint
CREATE TABLE "geo_cities" (
	"id" integer PRIMARY KEY,
	"country_code" char(2) NOT NULL,
	"admin1_code" text,
	"name" text NOT NULL,
	"name_en" text,
	"name_ru" text,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"population" integer NOT NULL,
	"timezone" text NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "geo_cities_id_country_code_unique" UNIQUE("id","country_code"),
	CONSTRAINT "geo_cities_population_check" CHECK ("population" >= 0)
);
--> statement-breakpoint
CREATE TABLE "geo_countries" (
	"code" char(2) PRIMARY KEY,
	"iso3" char(3) NOT NULL CONSTRAINT "geo_countries_iso3_unique" UNIQUE,
	"geoname_id" integer NOT NULL CONSTRAINT "geo_countries_geoname_id_unique" UNIQUE,
	"continent" char(2) NOT NULL,
	"name_en" text NOT NULL,
	"name_ru" text NOT NULL,
	"population" bigint NOT NULL,
	CONSTRAINT "geo_countries_code_check" CHECK ("code" ~ '^[A-Z]{2}$')
);
--> statement-breakpoint
CREATE TABLE "geo_region_countries" (
	"region_code" text,
	"country_code" char(2),
	CONSTRAINT "geo_region_countries_pkey" PRIMARY KEY("region_code","country_code")
);
--> statement-breakpoint
CREATE TABLE "geo_regions" (
	"code" text PRIMARY KEY,
	"name_en" text NOT NULL,
	"name_ru" text NOT NULL,
	"description" text NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "geo_regions_code_check" CHECK ("code" ~ '^[a-z][a-z_]*$')
);
--> statement-breakpoint
CREATE TABLE "vacancies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"source" text NOT NULL,
	"source_url" text NOT NULL,
	"source_name" text NOT NULL,
	"posted_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"closed_reason" text,
	"language" char(2) NOT NULL,
	"requisition_id" text,
	"fingerprint" text NOT NULL,
	"duplicate_of_id" uuid,
	"title" text NOT NULL,
	"occupation_id" text NOT NULL,
	"suggested_occupation" text,
	"seniorities" text[] DEFAULT '{}'::text[] NOT NULL,
	"experience_years_min" smallint,
	"company" text,
	"company_url" text,
	"company_id" uuid,
	"hiring_party" text NOT NULL,
	"workplace" text,
	"is_remote_from_anywhere" boolean NOT NULL,
	"locations" text[] DEFAULT '{}'::text[] NOT NULL,
	"work_hours" text[] DEFAULT '{}'::text[] NOT NULL,
	"contract_types" text[] DEFAULT '{}'::text[] NOT NULL,
	"salary_min" numeric,
	"salary_max" numeric,
	"salary_currency" text,
	"salary_period" text,
	"salary_gross" boolean,
	"salary_source" text,
	"salary_month_min_usd" numeric,
	"salary_month_max_usd" numeric,
	"salary_raw" text,
	"equity" boolean,
	"languages" jsonb DEFAULT '[]' NOT NULL,
	"relocation" boolean,
	"visa_sponsorship" boolean,
	"apply" jsonb NOT NULL,
	"summary" text NOT NULL,
	"responsibilities" text[] DEFAULT '{}'::text[] NOT NULL,
	"requirements" text[] DEFAULT '{}'::text[] NOT NULL,
	"benefits" text[] DEFAULT '{}'::text[] NOT NULL,
	"search_vector" tsvector NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vacancies_source_check" CHECK ("source" IN ('api')),
	CONSTRAINT "vacancies_closed_reason_presence_check" CHECK (("closed_at" IS NULL) = ("closed_reason" IS NULL)),
	CONSTRAINT "vacancies_closed_reason_check" CHECK ("closed_reason" IN ('gone', 'source_closed', 'expired', 'manual')),
	CONSTRAINT "vacancies_seniorities_check" CHECK ("seniorities" <@ ARRAY['intern', 'junior', 'middle', 'senior', 'lead', 'principal', 'head']),
	CONSTRAINT "vacancies_hiring_party_check" CHECK ("hiring_party" IN ('employer', 'agency', 'unknown')),
	CONSTRAINT "vacancies_workplace_check" CHECK ("workplace" IN ('remote', 'hybrid', 'onsite')),
	CONSTRAINT "vacancies_work_hours_check" CHECK ("work_hours" <@ ARRAY['full_time', 'part_time']),
	CONSTRAINT "vacancies_contract_types_check" CHECK ("contract_types" <@ ARRAY['employee', 'contractor', 'freelance', 'temporary']),
	CONSTRAINT "vacancies_salary_period_check" CHECK ("salary_period" IN ('hour', 'day', 'week', 'month', 'year')),
	CONSTRAINT "vacancies_salary_source_check" CHECK ("salary_source" IN ('provider', 'text')),
	CONSTRAINT "vacancies_experience_years_min_check" CHECK ("experience_years_min" BETWEEN 0 AND 30),
	CONSTRAINT "vacancies_languages_check" CHECK (jsonb_typeof("languages") = 'array'),
	CONSTRAINT "vacancies_duplicate_of_id_check" CHECK ("duplicate_of_id" <> "id")
);
--> statement-breakpoint
CREATE INDEX "geo_aliases_normalized_index" ON "geo_aliases" ("normalized");--> statement-breakpoint
CREATE INDEX "geo_aliases_normalized_trgm_index" ON "geo_aliases" USING gin ("normalized" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "geo_cities_country_code_population_index" ON "geo_cities" ("country_code","population" DESC NULLS LAST) WHERE "archived_at" IS NULL;--> statement-breakpoint
CREATE INDEX "geo_region_countries_country_code_index" ON "geo_region_countries" ("country_code");--> statement-breakpoint
CREATE INDEX "vacancies_search_vector_index" ON "vacancies" USING gin ("search_vector");--> statement-breakpoint
CREATE INDEX "vacancies_feed_index" ON "vacancies" ("posted_at") WHERE "duplicate_of_id" IS NULL AND "closed_at" IS NULL;--> statement-breakpoint
CREATE INDEX "vacancies_salary_month_min_usd_index" ON "vacancies" ("salary_month_min_usd");--> statement-breakpoint
CREATE INDEX "vacancies_salary_month_max_usd_index" ON "vacancies" ("salary_month_max_usd");--> statement-breakpoint
CREATE INDEX "vacancies_fingerprint_index" ON "vacancies" ("fingerprint");--> statement-breakpoint
CREATE INDEX "vacancies_duplicate_of_id_index" ON "vacancies" ("duplicate_of_id") WHERE "duplicate_of_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "vacancies_company_id_index" ON "vacancies" ("company_id");--> statement-breakpoint
CREATE INDEX "vacancies_occupation_id_index" ON "vacancies" ("occupation_id");--> statement-breakpoint
CREATE INDEX "vacancies_source_index" ON "vacancies" ("source");--> statement-breakpoint
ALTER TABLE "geo_aliases" ADD CONSTRAINT "geo_aliases_country_code_geo_countries_code_fkey" FOREIGN KEY ("country_code") REFERENCES "geo_countries"("code") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "geo_aliases" ADD CONSTRAINT "geo_aliases_region_code_geo_regions_code_fkey" FOREIGN KEY ("region_code") REFERENCES "geo_regions"("code") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "geo_aliases" ADD CONSTRAINT "geo_aliases_city_id_geo_cities_id_fkey" FOREIGN KEY ("city_id") REFERENCES "geo_cities"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "geo_cities" ADD CONSTRAINT "geo_cities_country_code_geo_countries_code_fkey" FOREIGN KEY ("country_code") REFERENCES "geo_countries"("code") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "geo_region_countries" ADD CONSTRAINT "geo_region_countries_region_code_geo_regions_code_fkey" FOREIGN KEY ("region_code") REFERENCES "geo_regions"("code") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "geo_region_countries" ADD CONSTRAINT "geo_region_countries_country_code_geo_countries_code_fkey" FOREIGN KEY ("country_code") REFERENCES "geo_countries"("code") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "vacancies" ADD CONSTRAINT "vacancies_duplicate_of_id_vacancies_id_fkey" FOREIGN KEY ("duplicate_of_id") REFERENCES "vacancies"("id") ON DELETE SET NULL;