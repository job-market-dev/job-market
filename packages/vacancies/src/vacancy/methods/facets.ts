import { Db, companies, vacancies } from '@job-market/database';
import type { SQL } from 'drizzle-orm';
import { and, asc, eq, sql } from 'drizzle-orm';
import { DateTime, Effect, Record } from 'effect';

import { filterSqlsOf, liveVacancyOf } from '../internal/list-sql.ts';
import type { FilterParam, FilterSql } from '../internal/list-sql.ts';
import { searchConditionOf, searchTsqueryOf } from '../internal/search-sql.ts';
import type { SearchQuery, VacancyFilters } from '../types.ts';
import type { FilterCounts, VacancyFacets } from '../types.ts';

const countValues = Effect.fn('countValues')(function* (
  where: SQL | undefined,
  valueConditions: FilterSql['valueConditions'],
) {
  const db = yield* Db;
  const [counts] = yield* db
    .select(
      Object.fromEntries(
        valueConditions.map(([value, condition]) => [
          value,
          sql<number>`count(*) filter (where ${condition})`.mapWith(Number),
        ]),
      ),
    )
    .from(vacancies)
    .where(where);
  const filterCounts: FilterCounts = Object.fromEntries(
    valueConditions.map(([value]) => [value, counts?.[value] ?? 0]),
  );
  return filterCounts;
});

const countCompanies = Effect.fn('countCompanies')(function* (
  live: SQL | undefined,
  otherFilters: SQL | undefined,
) {
  const db = yield* Db;
  return yield* db
    .select({
      id: companies.id,
      name: companies.name,
      vacancyCount:
        sql<number>`count(*) filter (where ${otherFilters ?? sql`true`})`.mapWith(
          Number,
        ),
    })
    .from(vacancies)
    .innerJoin(companies, eq(vacancies.companyId, companies.id))
    .where(live)
    .groupBy(companies.id)
    .orderBy(asc(companies.name), asc(companies.id));
});

export const facets = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('Vacancies.facets')(
    function* (filters: VacancyFilters, search?: Omit<SearchQuery, 'sort'>) {
      const now = yield* DateTime.now;
      const filterSqls = filterSqlsOf(filters, now);
      const live = liveVacancyOf(now);
      const searched = searchConditionOf(searchTsqueryOf(search), search?.in);
      const otherFiltersOf = (param: FilterParam): SQL | undefined =>
        and(
          searched,
          ...Object.entries(filterSqls).map(([otherParam, { selected }]) =>
            otherParam === param ? undefined : selected,
          ),
        );
      const { counts, companyCounts } = yield* Effect.all(
        {
          counts: Effect.all(
            Record.map(
              Record.remove(filterSqls, 'company'),
              ({ valueConditions }, param) =>
                countValues(and(live, otherFiltersOf(param)), valueConditions),
            ),
            { concurrency: 'unbounded' },
          ),
          companyCounts: countCompanies(live, otherFiltersOf('company')),
        },
        { concurrency: 'unbounded' },
      );
      const vacancyFacets: VacancyFacets = {
        ...counts,
        company: Object.fromEntries(
          companyCounts.map(({ id, vacancyCount }) => [id, vacancyCount]),
        ),
        companies: companyCounts.map(({ id, name }) => ({ id, name })),
      };
      return vacancyFacets;
    },
    Effect.provideService(Db, db),
  );
});
