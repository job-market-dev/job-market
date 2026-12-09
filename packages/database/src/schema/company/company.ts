import { sql } from 'drizzle-orm';
import { check, snakeCase, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const companies = snakeCase.table(
  'companies',
  {
    id: uuid().primaryKey().defaultRandom(),
    name: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  () => [check('companies_name_check', sql`"name" <> ''`)],
);

export type CompanyRow = typeof companies.$inferSelect;
export type NewCompanyRow = typeof companies.$inferInsert;
