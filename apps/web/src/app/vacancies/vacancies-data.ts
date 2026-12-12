import { Db, boards, companies, rawJobs } from '@job-market/database';
import type { BoardProvider, SalaryPeriod } from '@job-market/database/values';
import { asc, count, desc, eq, isNull } from 'drizzle-orm';
import { Effect } from 'effect';

export const VACANCIES_PAGE_SIZE = 50;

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

const isOpen = isNull(rawJobs.closedAt);

const loadOpenVacancies = Effect.fn('loadOpenVacancies')(function* (
  page: number,
) {
  const db = yield* Db;
  return yield* db
    .select({
      id: rawJobs.id,
      title: rawJobs.title,
      url: rawJobs.url,
      company: companies.name,
      locations: rawJobs.locations,
      salaryMin: rawJobs.salaryMin,
      salaryMax: rawJobs.salaryMax,
      salaryCurrency: rawJobs.salaryCurrency,
      salaryPeriod: rawJobs.salaryPeriod,
      publishedAt: rawJobs.publishedAt,
      provider: boards.provider,
    })
    .from(rawJobs)
    .innerJoin(boards, eq(rawJobs.boardId, boards.id))
    .innerJoin(companies, eq(boards.companyId, companies.id))
    .where(isOpen)
    .orderBy(desc(rawJobs.publishedAt), asc(rawJobs.id))
    .limit(VACANCIES_PAGE_SIZE)
    .offset((page - 1) * VACANCIES_PAGE_SIZE);
});

const countOpenVacancies = Effect.fn('countOpenVacancies')(function* () {
  const db = yield* Db;
  const [totals] = yield* db
    .select({ total: count() })
    .from(rawJobs)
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
