import { text, timestamp, unique, uuid, snakeCase } from 'drizzle-orm/pg-core';

import { POST_SOURCES } from '../../values.ts';

export const legacyPosts = snakeCase.table(
  'legacy_posts',
  {
    id: uuid().primaryKey().defaultRandom(),
    source: text({ enum: POST_SOURCES }).notNull(),
    externalId: text().notNull(),
    url: text().notNull(),
    content: text().notNull(),
    postedAt: timestamp({ withTimezone: true }).notNull(),
    authorName: text().notNull(),
    authorUrl: text().notNull(),
    authorHeadline: text(),
    authorHandle: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('legacy_posts_source_external_id_unique').on(
      table.source,
      table.externalId,
    ),
  ],
);

export type LegacyPostRow = typeof legacyPosts.$inferSelect;
export type NewLegacyPostRow = typeof legacyPosts.$inferInsert;
