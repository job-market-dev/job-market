import { Db, companies, vacancies } from '@job-market/database';
import { and, asc, count, desc, eq } from 'drizzle-orm';
import { DateTime, Effect } from 'effect';

import { VACANCY_PAGE_SIZE } from '../constants.ts';
import {
  filterSqlsOf,
  listedColumns,
  liveVacancyOf,
} from '../internal/list-sql.ts';
import type { VacancyFilters } from '../types.ts';
import type { VacancyPage } from '../types.ts';

export const list = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('Vacancies.list')(function* (
    filters: VacancyFilters,
    page: number,
  ) {
    const now = yield* DateTime.now;
    const isListed = and(
      liveVacancyOf(now),
      ...Object.values(filterSqlsOf(filters, now)).map(
        ({ selected }) => selected,
      ),
    );
    const [listed, [totals]] = yield* Effect.all(
      [
        db
          .select(listedColumns)
          .from(vacancies)
          .leftJoin(companies, eq(vacancies.companyId, companies.id))
          .where(isListed)
          .orderBy(desc(vacancies.postedAt), asc(vacancies.id))
          .limit(VACANCY_PAGE_SIZE)
          .offset((page - 1) * VACANCY_PAGE_SIZE),
        db.select({ total: count() }).from(vacancies).where(isListed),
      ],
      { concurrency: 'unbounded' },
    );
    const vacancyPage: VacancyPage = {
      vacancies: listed,
      total: totals?.total ?? 0,
    };
    return vacancyPage;
  });
});
