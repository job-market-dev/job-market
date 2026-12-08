import { sql } from 'drizzle-orm';
import {
  check,
  index,
  primaryKey,
  text,
  timestamp,
  uuid,
  snakeCase,
} from 'drizzle-orm/pg-core';

import { COMPANY_KEY_KINDS } from '../../values.ts';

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

export const companyKeys = snakeCase.table(
  'company_keys',
  {
    kind: text({ enum: COMPANY_KEY_KINDS }).notNull(),
    value: text().notNull(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.kind, table.value] }),
    check(
      'company_keys_kind_check',
      sql`"kind" IN (${sql.raw(COMPANY_KEY_KINDS.map((kind) => `'${kind}'`).join(', '))})`,
    ),
    index('company_keys_company_id_index').on(table.companyId),
  ],
);

export type CompanyRow = typeof companies.$inferSelect;
export type NewCompanyRow = typeof companies.$inferInsert;
export type CompanyKeyRow = typeof companyKeys.$inferSelect;
