import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  snakeCase,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import {
  BOARD_PROVIDERS,
  PROVIDER_VACANCY_STATUSES,
  SALARY_PERIODS,
  WORKPLACES,
} from '../../values.ts';
import { sqlTextList } from '../columns/sql-text-list.ts';
import { companies } from '../company/company.ts';
import { vacancies } from '../vacancy/vacancy.ts';

export const apiBoards = snakeCase.schema('api_boards');

export const boards = apiBoards.table(
  'boards',
  {
    id: uuid().primaryKey().defaultRandom(),
    provider: text({ enum: BOARD_PROVIDERS }).notNull(),
    url: text().notNull().unique('boards_url_unique'),
    name: text().notNull(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    enabled: boolean().notNull().default(true),
    intervalMinutes: integer().notNull().default(1440),
    nextRunAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lastFetchedAt: timestamp({ withTimezone: true }),
    lastSuccessAt: timestamp({ withTimezone: true }),
    consecutiveFailures: integer().notNull().default(0),
    lastError: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check(
      'boards_url_check',
      sql`"url" = lower("url") AND "url" !~ '[?#]' AND "url" !~ '/$'`,
    ),
    check(
      'boards_provider_check',
      sql`"provider" IN (${sqlTextList(BOARD_PROVIDERS)})`,
    ),
    check('boards_interval_minutes_check', sql`"interval_minutes" >= 15`),
    check(
      'boards_consecutive_failures_check',
      sql`"consecutive_failures" >= 0`,
    ),
    index('boards_next_run_at_index')
      .on(table.nextRunAt)
      .where(sql`"enabled"`),
  ],
);

export type Board = typeof boards.$inferSelect;
export type NewBoard = typeof boards.$inferInsert;

export const providerVacancies = apiBoards.table(
  'provider_vacancies',
  {
    id: uuid().primaryKey().defaultRandom(),
    boardId: uuid()
      .notNull()
      .references(() => boards.id, { onDelete: 'restrict' }),
    externalId: text().notNull(),
    url: text().notNull(),
    title: text().notNull(),
    locations: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    workplace: text({ enum: WORKPLACES }),
    salaryMin: numeric({ mode: 'number' }),
    salaryMax: numeric({ mode: 'number' }),
    salaryCurrency: text(),
    salaryPeriod: text({ enum: SALARY_PERIODS }),
    content: text().notNull(),
    publishedAt: timestamp({ withTimezone: true }).notNull(),
    expiresAt: timestamp({ withTimezone: true }),
    raw: jsonb().notNull(),
    contentHash: text().notNull(),
    closedAt: timestamp({ withTimezone: true }),
    vacancyId: uuid()
      .unique('provider_vacancies_vacancy_id_unique')
      .references(() => vacancies.id, { onDelete: 'set null' }),
    status: text({ enum: PROVIDER_VACANCY_STATUSES })
      .notNull()
      .default('pending'),
    attempts: integer().notNull().default(0),
    processedAt: timestamp({ withTimezone: true }),
    lastError: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    unique('provider_vacancies_board_id_external_id_unique').on(
      table.boardId,
      table.externalId,
    ),
    check(
      'provider_vacancies_vacancy_id_check',
      sql`"vacancy_id" IS NULL OR "status" = 'done'`,
    ),
    check(
      'provider_vacancies_status_check',
      sql`"status" IN (${sqlTextList(PROVIDER_VACANCY_STATUSES)})`,
    ),
    check(
      'provider_vacancies_workplace_check',
      sql`"workplace" IN (${sqlTextList(WORKPLACES)})`,
    ),
    check(
      'provider_vacancies_salary_period_check',
      sql`"salary_period" IN (${sqlTextList(SALARY_PERIODS)})`,
    ),
    check(
      'provider_vacancies_last_error_check',
      sql`("status" = 'failed') = ("last_error" IS NOT NULL)`,
    ),
    index('provider_vacancies_pending_index')
      .on(table.boardId)
      .where(sql`"status" = 'pending'`),
    index('provider_vacancies_open_index')
      .on(table.boardId)
      .where(sql`"closed_at" IS NULL`),
  ],
);

export type ProviderVacancy = typeof providerVacancies.$inferSelect;
export type NewProviderVacancy = typeof providerVacancies.$inferInsert;
