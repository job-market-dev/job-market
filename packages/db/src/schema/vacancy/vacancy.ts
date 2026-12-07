import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
  snakeCase,
} from 'drizzle-orm/pg-core';

import {
  EMPLOYMENT_TYPES,
  HIRING_PARTIES,
  SALARY_PERIODS,
  SENIORITIES,
  VACANCY_SCHEMA_VERSIONS,
  WORKPLACES,
} from '../../values.ts';
import type {
  VacancyApply,
  VacancyLanguage,
  VacancySchemaVersion,
} from '../../values.ts';
import { tsvector } from '../columns/tsvector.ts';
import { companies } from '../company/company.ts';
import { occupations } from '../occupation/occupation.ts';
import { publications } from '../publication/publication.ts';

const searchVector = sql`setweight(to_tsvector('russian', "title"), 'A')
  || setweight(to_tsvector('russian', coalesce("company", '') || ' ' || immutable_array_to_string("skills", ' ') || ' ' || immutable_array_to_string("nice_skills", ' ')), 'B')
  || setweight(to_tsvector('russian', "summary" || ' ' || immutable_array_to_string("locations", ' ') || ' ' || coalesce("salary_raw", '') || ' ' || immutable_array_to_string("responsibilities", ' ') || ' ' || immutable_array_to_string("requirements", ' ')), 'C')`;

const emptyTextArray = sql`'{}'::text[]`;

export const vacancies = snakeCase.table(
  'vacancies',
  {
    id: uuid().primaryKey().defaultRandom(),
    publicationId: uuid()
      .notNull()
      .references(() => publications.id, { onDelete: 'cascade' }),
    position: integer().notNull(),
    schemaVersion: smallint().$type<VacancySchemaVersion>().notNull(),
    title: text().notNull(),
    company: text(),
    companyUrl: text(),
    hiringParty: text({ enum: HIRING_PARTIES }).notNull(),
    companyId: uuid().references(() => companies.id, { onDelete: 'restrict' }),
    occupationId: text().references(() => occupations.id, {
      onDelete: 'restrict',
    }),
    suggestedOccupation: text(),
    seniority: text({ enum: SENIORITIES }),
    experienceYearsMin: smallint(),
    workplace: text({ enum: WORKPLACES }),
    isRemoteFromAnywhere: boolean().notNull(),
    locations: text().array().notNull().default(emptyTextArray),
    employmentTypes: text({ enum: EMPLOYMENT_TYPES })
      .array()
      .notNull()
      .default(emptyTextArray),
    salaryMin: numeric({ mode: 'number' }),
    salaryMax: numeric({ mode: 'number' }),
    salaryCurrency: text(),
    salaryPeriod: text({ enum: SALARY_PERIODS }),
    salaryRaw: text(),
    salaryGross: boolean(),
    equity: boolean(),
    skills: text().array().notNull().default(emptyTextArray),
    niceSkills: text().array().notNull().default(emptyTextArray),
    languages: jsonb()
      .$type<readonly VacancyLanguage[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    relocation: boolean(),
    visaSponsorship: boolean(),
    apply: jsonb().$type<VacancyApply>().notNull(),
    summary: text().notNull(),
    responsibilities: text().array().notNull().default(emptyTextArray),
    requirements: text().array().notNull().default(emptyTextArray),
    benefits: text().array().notNull().default(emptyTextArray),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    searchVector: tsvector().notNull().generatedAlwaysAs(searchVector),
  },
  (table) => [
    unique('vacancies_publication_id_position_unique').on(
      table.publicationId,
      table.position,
    ),
    check(
      'vacancies_schema_version_check',
      sql`"schema_version" IN (${sql.raw(VACANCY_SCHEMA_VERSIONS.join(', '))})`,
    ),
    check(
      'vacancies_occupation_check',
      sql`"schema_version" = 1 OR "occupation_id" IS NOT NULL`,
    ),
    check(
      'vacancies_experience_years_min_check',
      sql`"experience_years_min" BETWEEN 0 AND 30`,
    ),
    check(
      'vacancies_languages_check',
      sql`jsonb_typeof("languages") = 'array'`,
    ),
    index('vacancies_created_at_index').on(table.createdAt),
    index('vacancies_search_vector_index').using('gin', table.searchVector),
    index('vacancies_occupation_id_index').on(table.occupationId),
    index('vacancies_company_id_index').on(table.companyId),
  ],
);

export type VacancyRow = typeof vacancies.$inferSelect;
export type NewVacancyRow = typeof vacancies.$inferInsert;
