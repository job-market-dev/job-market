import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  text,
  timestamp,
  uuid,
  snakeCase,
} from 'drizzle-orm/pg-core';

import { SOURCE_RUN_STATUSES } from '../../values.ts';
import { sources } from './source.ts';

export const sourceRuns = snakeCase.table(
  'source_runs',
  {
    id: uuid().primaryKey().defaultRandom(),
    sourceId: uuid()
      .notNull()
      .references(() => sources.id, { onDelete: 'cascade' }),
    status: text({ enum: SOURCE_RUN_STATUSES }).notNull(),
    inserted: integer().notNull(),
    error: text(),
    startedAt: timestamp({ withTimezone: true }).notNull(),
    finishedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'source_runs_status_check',
      sql`"status" IN ('done', 'more', 'failed')`,
    ),
    check('source_runs_inserted_check', sql`"inserted" >= 0`),
    check(
      'source_runs_error_check',
      sql`("status" = 'failed') = ("error" IS NOT NULL)`,
    ),
    index('source_runs_finished_at_index').on(table.finishedAt),
    index('source_runs_source_id_index').on(table.sourceId),
  ],
);

export type SourceRunRow = typeof sourceRuns.$inferSelect;
export type NewSourceRunRow = typeof sourceRuns.$inferInsert;
