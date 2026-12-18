import { Db, companies, vacancies } from '@job-market/database';
import { and, count, eq } from 'drizzle-orm';
import { DateTime, Effect } from 'effect';

import { VACANCY_PAGE_SIZE } from '../constants.ts';
import {
  filterSqlsOf,
  listedColumns,
  liveVacancyOf,
} from '../internal/list-sql.ts';
import {
  listOrderOf,
  matchedWords,
  searchConditionOf,
  searchTsqueryOf,
} from '../internal/search-sql.ts';
import { titlePartsOf, titleWordsOf } from '../internal/title-parts.ts';
import type { SearchQuery, VacancyFilters } from '../types.ts';
import type { VacancyPage } from '../types.ts';

export const list = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('Vacancies.list')(
    function* (filters: VacancyFilters, page: number, search?: SearchQuery) {
      const now = yield* DateTime.now;
      const tsquery = searchTsqueryOf(search);
      const isListed = and(
        liveVacancyOf(now),
        ...Object.values(filterSqlsOf(filters, now)).map(
          ({ selected }) => selected,
        ),
        searchConditionOf(tsquery, search?.in),
      );
      const [listed, [totals]] = yield* Effect.all(
        [
          db
            .select(listedColumns)
            .from(vacancies)
            .leftJoin(companies, eq(vacancies.companyId, companies.id))
            .where(isListed)
            .orderBy(...listOrderOf(tsquery, search?.sort))
            .limit(VACANCY_PAGE_SIZE)
            .offset((page - 1) * VACANCY_PAGE_SIZE),
          db.select({ total: count() }).from(vacancies).where(isListed),
        ],
        { concurrency: 'unbounded' },
      );
      const matched =
        tsquery === undefined
          ? new Set<string>()
          : yield* matchedWords(
              [...new Set(listed.flatMap(({ title }) => titleWordsOf(title)))],
              tsquery,
            );
      const vacancyPage: VacancyPage = {
        vacancies: listed.map((vacancy) =>
          Object.assign(
            { titleParts: titlePartsOf(vacancy.title, matched) },
            vacancy,
          ),
        ),
        total: totals?.total ?? 0,
      };
      return vacancyPage;
    },
    Effect.provideService(Db, db),
  );
});
