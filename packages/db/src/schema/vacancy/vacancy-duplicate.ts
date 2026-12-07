import { index, text, timestamp, uuid, snakeCase } from 'drizzle-orm/pg-core';

import { publications } from '../publication/publication.ts';

export const vacancyDuplicates = snakeCase.table(
  'vacancy_duplicates',
  {
    id: uuid().primaryKey().defaultRandom(),
    publicationId: uuid()
      .notNull()
      .references(() => publications.id, { onDelete: 'cascade' }),
    originalId: uuid()
      .notNull()
      .references(() => publications.id, { onDelete: 'cascade' }),
    title: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('vacancy_duplicates_publication_id_index').on(table.publicationId),
    index('vacancy_duplicates_created_at_index').on(table.createdAt),
  ],
);

export type VacancyDuplicateRow = typeof vacancyDuplicates.$inferSelect;
export type NewVacancyDuplicateRow = typeof vacancyDuplicates.$inferInsert;
