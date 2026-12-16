import { Db, boards, companies, providerVacancies } from '@job-market/database';
import type { BoardProvider, SalaryPeriod } from '@job-market/database/values';
import { asc, count, desc, eq, isNull } from 'drizzle-orm';
import { Effect } from 'effect';

export const VACANCIES_PAGE_SIZE = 20;

export type VacancyItem = {
  readonly id: string;
  readonly title: string;
  readonly url: string;
  readonly company: string;
  readonly locations: readonly string[];
  readonly salaryMin: number | null;
  readonly salaryMax: number | null;
  readonly salaryCurrency: string | null;
  readonly salaryPeriod: SalaryPeriod | null;
  readonly publishedAt: Date;
  readonly provider: BoardProvider;
};

type VacancyPage = {
  readonly vacancies: readonly VacancyItem[];
  readonly total: number;
};

const isOpen = isNull(providerVacancies.closedAt);

const loadOpenVacancies = Effect.fn('loadOpenVacancies')(function* (
  page: number,
) {
  const db = yield* Db;
  return yield* db
    .select({
      id: providerVacancies.id,
      title: providerVacancies.title,
      url: providerVacancies.url,
      company: companies.name,
      locations: providerVacancies.locations,
      salaryMin: providerVacancies.salaryMin,
      salaryMax: providerVacancies.salaryMax,
      salaryCurrency: providerVacancies.salaryCurrency,
      salaryPeriod: providerVacancies.salaryPeriod,
      publishedAt: providerVacancies.publishedAt,
      provider: boards.provider,
    })
    .from(providerVacancies)
    .innerJoin(boards, eq(providerVacancies.boardId, boards.id))
    .innerJoin(companies, eq(boards.companyId, companies.id))
    .where(isOpen)
    .orderBy(desc(providerVacancies.publishedAt), asc(providerVacancies.id))
    .limit(VACANCIES_PAGE_SIZE)
    .offset((page - 1) * VACANCIES_PAGE_SIZE);
});

const countOpenVacancies = Effect.fn('countOpenVacancies')(function* () {
  const db = yield* Db;
  const [totals] = yield* db
    .select({ total: count() })
    .from(providerVacancies)
    .where(isOpen);
  return totals?.total ?? 0;
});

export const loadVacancyPage = Effect.fn('loadVacancyPage')(function* (
  page: number,
) {
  const [vacancies, total] = yield* Effect.all(
    [loadOpenVacancies(page), countOpenVacancies()],
    { concurrency: 'unbounded' },
  );
  const vacancyPage: VacancyPage = { vacancies, total };
  return vacancyPage;
});
