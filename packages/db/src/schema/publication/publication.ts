import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  unique,
  uuid,
  snakeCase,
} from 'drizzle-orm/pg-core';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

import {
  CONNECTORS,
  NOT_VACANCY_REASONS,
  PUBLICATION_STATUSES,
} from '../../values.ts';
import { authors } from './author.ts';
import { sources } from './source.ts';

export const publications = snakeCase.table(
  'publications',
  {
    id: uuid().primaryKey().defaultRandom(),
    sourceId: uuid().notNull(),
    connector: text({ enum: CONNECTORS }).notNull(),
    externalId: text().notNull(),
    url: text().notNull(),
    content: text().notNull(),
    postedAt: timestamp({ withTimezone: true }).notNull(),
    payload: jsonb(),
    contentHash: text().notNull(),
    status: text({ enum: PUBLICATION_STATUSES }).notNull().default('pending'),
    attempts: integer().notNull().default(0),
    claimedAt: timestamp({ withTimezone: true }),
    processedAt: timestamp({ withTimezone: true }),
    lastError: text(),
    notVacancyReason: text({ enum: NOT_VACANCY_REASONS }),
    note: text(),
    duplicateOfId: uuid().references((): AnyPgColumn => publications.id, {
      onDelete: 'set null',
    }),
    authorId: uuid(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    foreignKey({
      columns: [table.sourceId, table.connector],
      foreignColumns: [sources.id, sources.connector],
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.authorId, table.connector],
      foreignColumns: [authors.id, authors.connector],
    }).onDelete('restrict'),
    unique('publications_connector_external_id_unique').on(
      table.connector,
      table.externalId,
    ),
    check(
      'publications_status_check',
      sql`"status" IN ('pending', 'processing', 'vacancy', 'not_vacancy', 'duplicate', 'failed')`,
    ),
    index('publications_content_hash_index').on(table.contentHash),
    index('publications_status_claimed_at_index')
      .on(table.status, table.claimedAt)
      .where(sql`"status" IN ('pending', 'processing')`),
    index('publications_source_id_index').on(table.sourceId),
    index('publications_author_id_index')
      .on(table.authorId)
      .where(sql`"author_id" IS NOT NULL`),
  ],
);

export type PublicationRow = typeof publications.$inferSelect;
export type NewPublicationRow = typeof publications.$inferInsert;
