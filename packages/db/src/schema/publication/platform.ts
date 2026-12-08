import { sql } from 'drizzle-orm';
import { check, text, timestamp, snakeCase } from 'drizzle-orm/pg-core';

export const platforms = snakeCase.table(
  'platforms',
  {
    id: text().primaryKey(),
    name: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  () => [check('platforms_id_check', sql`"id" ~ '^[a-z0-9-]+$'`)],
);

export type PlatformRow = typeof platforms.$inferSelect;
export type NewPlatformRow = typeof platforms.$inferInsert;
