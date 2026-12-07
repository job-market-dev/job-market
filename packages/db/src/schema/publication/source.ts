import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  unique,
  uuid,
  snakeCase,
} from 'drizzle-orm/pg-core';

import { CONNECTORS } from '../../values.ts';
import { platforms } from './platform.ts';

export const sources = snakeCase.table(
  'sources',
  {
    id: uuid().primaryKey().defaultRandom(),
    connector: text({ enum: CONNECTORS }).notNull(),
    key: text().notNull(),
    platform: text()
      .notNull()
      .references(() => platforms.id, { onDelete: 'restrict' }),
    name: text().notNull(),
    config: jsonb()
      .$type<Readonly<Record<string, unknown>>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    intervalMinutes: integer().notNull().default(1440),
    enabled: boolean().notNull().default(true),
    nextRunAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    cursor: jsonb(),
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
    unique('sources_connector_key_unique').on(table.connector, table.key),
    unique('sources_id_connector_unique').on(table.id, table.connector),
    check('sources_interval_minutes_check', sql`"interval_minutes" >= 15`),
    check(
      'sources_consecutive_failures_check',
      sql`"consecutive_failures" >= 0`,
    ),
    index('sources_next_run_at_index')
      .on(table.nextRunAt)
      .where(sql`"enabled"`),
  ],
);

export type SourceRow = typeof sources.$inferSelect;
export type NewSourceRow = typeof sources.$inferInsert;
