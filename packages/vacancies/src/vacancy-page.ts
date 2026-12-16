import { Db, companies, vacancies } from '@job-market/database';
import type { Vacancy } from '@job-market/database';
import { and, asc, count, desc, eq, gt, isNull, or, sql } from 'drizzle-orm';
import { DateTime, Effect } from 'effect';

export const VACANCY_PAGE_SIZE = 20;

export type ListedVacancy = Pick<
  Vacancy,
  | 'id'
  | 'title'
  | 'sourceUrl'
  | 'sourceName'
  | 'company'
  | 'postedAt'
  | 'workplace'
  | 'locations'
  | 'seniorities'
  | 'workHours'
  | 'contractTypes'
  | 'salaryMin'
  | 'salaryMax'
  | 'salaryCurrency'
  | 'salaryPeriod'
  | 'hiringParty'
  | 'relocation'
  | 'visaSponsorship'
  | 'equity'
  | 'summary'
>;

type VacancyPage = {
  readonly vacancies: readonly ListedVacancy[];
  readonly total: number;
};

const listedColumns = {
  id: vacancies.id,
  title: vacancies.title,
  sourceUrl: vacancies.sourceUrl,
  sourceName: vacancies.sourceName,
  company: sql<
    string | null
  >`coalesce(${companies.name}, ${vacancies.company})`,
  postedAt: vacancies.postedAt,
  workplace: vacancies.workplace,
  locations: vacancies.locations,
  seniorities: vacancies.seniorities,
  workHours: vacancies.workHours,
  contractTypes: vacancies.contractTypes,
  salaryMin: vacancies.salaryMin,
  salaryMax: vacancies.salaryMax,
  salaryCurrency: vacancies.salaryCurrency,
  salaryPeriod: vacancies.salaryPeriod,
  hiringParty: vacancies.hiringParty,
  relocation: vacancies.relocation,
  visaSponsorship: vacancies.visaSponsorship,
  equity: vacancies.equity,
  summary: vacancies.summary,
};

export const loadLiveVacancyPage = Effect.fn('loadLiveVacancyPage')(function* (
  page: number,
) {
  const db = yield* Db;
  const now = yield* DateTime.nowAsDate;
  const isLive = and(
    isNull(vacancies.closedAt),
    isNull(vacancies.duplicateOfId),
    or(isNull(vacancies.expiresAt), gt(vacancies.expiresAt, now)),
  );
  const [listed, [totals]] = yield* Effect.all(
    [
      db
        .select(listedColumns)
        .from(vacancies)
        .leftJoin(companies, eq(vacancies.companyId, companies.id))
        .where(isLive)
        .orderBy(desc(vacancies.postedAt), asc(vacancies.id))
        .limit(VACANCY_PAGE_SIZE)
        .offset((page - 1) * VACANCY_PAGE_SIZE),
      db.select({ total: count() }).from(vacancies).where(isLive),
    ],
    { concurrency: 'unbounded' },
  );
  const vacancyPage: VacancyPage = {
    vacancies: listed,
    total: totals?.total ?? 0,
  };
  return vacancyPage;
});
