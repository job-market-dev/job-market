import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  text,
  timestamp,
  unique,
  uuid,
  snakeCase,
} from 'drizzle-orm/pg-core';

import type { VacancyApply } from '../../values.ts';
import {
  EMPLOYMENT_TYPES,
  HIRING_PARTIES,
  SALARY_PERIODS,
  SENIORITIES,
  WORKPLACES,
} from '../../values.ts';
import { tsvector } from '../columns/tsvector.ts';
import { legacyPosts } from './legacy-post.ts';

const searchVector = sql`setweight(to_tsvector('russian', "title"), 'A')
  || setweight(to_tsvector('russian', coalesce("company", '') || ' ' || immutable_array_to_string("skills", ' ')), 'B')
  || setweight(to_tsvector('russian', "summary" || ' ' || immutable_array_to_string("locations", ' ') || ' ' || coalesce("salary_raw", '')), 'C')`;

export const legacyVacancies = snakeCase.table(
  'legacy_vacancies',
  {
    id: uuid().primaryKey().defaultRandom(),
    postId: uuid()
      .notNull()
      .references(() => legacyPosts.id, { onDelete: 'cascade' }),
    position: integer().notNull(),
    title: text().notNull(),
    company: text(),
    companyUrl: text(),
    hiringParty: text({ enum: HIRING_PARTIES }).notNull(),
    seniority: text({ enum: SENIORITIES }),
    workplace: text({ enum: WORKPLACES }),
    isRemoteFromAnywhere: boolean().notNull(),
    locations: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    employmentTypes: text({ enum: EMPLOYMENT_TYPES })
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    salaryMin: numeric({ mode: 'number' }),
    salaryMax: numeric({ mode: 'number' }),
    salaryCurrency: text(),
    salaryPeriod: text({ enum: SALARY_PERIODS }),
    salaryRaw: text(),
    skills: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    relocation: boolean(),
    visaSponsorship: boolean(),
    apply: jsonb().$type<VacancyApply>().notNull(),
    summary: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    searchVector: tsvector().notNull().generatedAlwaysAs(searchVector),
  },
  (table) => [
    unique('legacy_vacancies_post_id_position_unique').on(
      table.postId,
      table.position,
    ),
    index().on(table.createdAt),
    index().using('gin', table.searchVector),
  ],
);

export type LegacyVacancyRow = typeof legacyVacancies.$inferSelect;
export type NewLegacyVacancyRow = typeof legacyVacancies.$inferInsert;
