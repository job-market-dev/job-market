import { sql } from 'drizzle-orm';
import {
  check,
  index,
  primaryKey,
  smallint,
  text,
  uuid,
  snakeCase,
} from 'drizzle-orm/pg-core';

import { LINK_STATUSES } from '../../values.ts';
import { publications } from './publication.ts';

export const publicationLinks = snakeCase.table(
  'publication_links',
  {
    publicationId: uuid()
      .notNull()
      .references(() => publications.id, { onDelete: 'cascade' }),
    position: smallint().notNull(),
    url: text().notNull(),
    targetUrl: text(),
    host: text().notNull(),
    status: text({ enum: LINK_STATUSES }).notNull(),
    reader: text(),
    error: text(),
  },
  (table) => [
    primaryKey({ columns: [table.publicationId, table.position] }),
    check('publication_links_position_check', sql`"position" >= 0`),
    check(
      'publication_links_status_check',
      sql`"status" IN ('read', 'no_data', 'failed', 'unsupported', 'over_limit')`,
    ),
    check(
      'publication_links_error_check',
      sql`("status" = 'failed') = ("error" IS NOT NULL)`,
    ),
    index('publication_links_host_status_index').on(table.host, table.status),
  ],
);

export type PublicationLinkRow = typeof publicationLinks.$inferSelect;
export type NewPublicationLinkRow = typeof publicationLinks.$inferInsert;
