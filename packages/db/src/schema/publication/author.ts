import { text, timestamp, unique, uuid, snakeCase } from 'drizzle-orm/pg-core';

import { CONNECTORS } from '../../values.ts';

export const authors = snakeCase.table(
  'authors',
  {
    id: uuid().primaryKey().defaultRandom(),
    connector: text({ enum: CONNECTORS }).notNull(),
    externalId: text().notNull(),
    name: text().notNull(),
    url: text().notNull(),
    headline: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    unique('authors_connector_external_id_unique').on(
      table.connector,
      table.externalId,
    ),
    unique('authors_id_connector_unique').on(table.id, table.connector),
  ],
);

export type AuthorRow = typeof authors.$inferSelect;
export type NewAuthorRow = typeof authors.$inferInsert;
