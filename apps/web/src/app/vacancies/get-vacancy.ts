import {
  Db,
  authors,
  companies,
  platforms,
  publications,
  sources,
  vacancies,
} from '@job-market/db';
import type { VacancySchemaVersion } from '@job-market/db/values';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import { Effect } from 'effect';

import { loadPlaces } from './load-places.ts';
import { loadOccupationTree } from './occupation-tree.ts';
import { UUID, VACANCY_COLUMNS } from './search-vacancies.ts';
import type { VacancySearchItem } from './search-vacancies.ts';

export type SiblingVacancy = {
  readonly id: string;
  readonly title: string;
};

export type VacancyDetails = VacancySearchItem & {
  readonly occupationId: string | null;
  readonly schemaVersion: VacancySchemaVersion;
  readonly position: number;
  readonly content: string;
  readonly authorHeadline: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly siblings: readonly SiblingVacancy[];
};

export const getVacancy = Effect.fn('getVacancy')(function* (id: string) {
  if (!UUID.test(id)) return null;
  const db = yield* Db;
  const [row] = yield* db
    .select({
      ...VACANCY_COLUMNS,
      occupationId: vacancies.occupationId,
      schemaVersion: vacancies.schemaVersion,
      position: vacancies.position,
      publicationId: vacancies.publicationId,
      content: publications.content,
      authorHeadline: authors.headline,
      createdAt: sql<string>`to_json(${vacancies.createdAt}) #>> '{}'`,
      updatedAt: sql<string>`to_json(${vacancies.updatedAt}) #>> '{}'`,
    })
    .from(vacancies)
    .innerJoin(publications, eq(vacancies.publicationId, publications.id))
    .innerJoin(sources, eq(publications.sourceId, sources.id))
    .innerJoin(platforms, eq(sources.platform, platforms.id))
    .leftJoin(authors, eq(publications.authorId, authors.id))
    .leftJoin(companies, eq(vacancies.companyId, companies.id))
    .where(eq(vacancies.id, id));
  if (row === undefined) return null;

  const [tree, places, siblings] = yield* Effect.all(
    [
      loadOccupationTree(),
      loadPlaces([id]),
      db
        .select({ id: vacancies.id, title: vacancies.title })
        .from(vacancies)
        .where(
          and(
            eq(vacancies.publicationId, row.publicationId),
            ne(vacancies.id, id),
          ),
        )
        .orderBy(asc(vacancies.position)),
    ],
    { concurrency: 'unbounded' },
  );
  const { publicationId: _publicationId, ...vacancy } = row;
  const details: VacancyDetails = {
    ...vacancy,
    occupation: row.occupationId === null ? null : tree.path(row.occupationId),
    places: places.get(id) ?? [],
    siblings,
  };
  return details;
});
