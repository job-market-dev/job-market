import { Db, companies, vacancies } from '@job-market/database';
import type { Vacancy } from '@job-market/database';
import type { SQL } from 'drizzle-orm';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  isNull,
  or,
  sql,
} from 'drizzle-orm';
import { DateTime, Effect, Record } from 'effect';

const POSTED_DAYS = { '1d': 1, '3d': 3, '7d': 7, '30d': 30 } as const;

export type PostedPeriod = keyof typeof POSTED_DAYS;

const POSTED_PERIODS: readonly PostedPeriod[] = ['1d', '3d', '7d', '30d'];

export type VacancyFilters = {
  readonly posted: readonly PostedPeriod[];
};

type FilterParam = keyof VacancyFilters;

type FilterSql = {
  readonly selected: SQL | undefined;
  readonly valueConditions: readonly (readonly [string, SQL])[];
};

type FilterSqls = { readonly [Param in FilterParam]: FilterSql };

function filterSqlOf<Value extends string>(
  values: readonly Value[],
  selected: readonly Value[],
  conditionOf: (value: Value) => SQL,
): FilterSql {
  return {
    selected: or(...selected.map((value) => conditionOf(value))),
    valueConditions: values.map((value) => [value, conditionOf(value)]),
  };
}

function filterSqlsOf(filters: VacancyFilters, now: DateTime.Utc): FilterSqls {
  return {
    posted: filterSqlOf(POSTED_PERIODS, filters.posted, (period) =>
      gte(
        vacancies.postedAt,
        DateTime.toDate(DateTime.subtract(now, { days: POSTED_DAYS[period] })),
      ),
    ),
  };
}

function liveVacancyOf(now: DateTime.Utc): SQL | undefined {
  return and(
    isNull(vacancies.closedAt),
    isNull(vacancies.duplicateOfId),
    or(
      isNull(vacancies.expiresAt),
      gt(vacancies.expiresAt, DateTime.toDate(now)),
    ),
  );
}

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
  filters: VacancyFilters,
  page: number,
  now: DateTime.Utc,
) {
  const db = yield* Db;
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

export type FilterCounts = { readonly [value: string]: number };

export type VacancyFacets = {
  readonly [Param in keyof VacancyFilters]: FilterCounts;
};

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

export const loadVacancyFacets = Effect.fn('loadVacancyFacets')(function* (
  filters: VacancyFilters,
  now: DateTime.Utc,
) {
  const filterSqls = filterSqlsOf(filters, now);
  const live = liveVacancyOf(now);
  const facets: VacancyFacets = yield* Effect.all(
    Record.map(filterSqls, ({ valueConditions }, param) =>
      countValues(
        and(
          live,
          ...Object.entries(filterSqls).map(([otherParam, { selected }]) =>
            otherParam === param ? undefined : selected,
          ),
        ),
        valueConditions,
      ),
    ),
    { concurrency: 'unbounded' },
  );
  return facets;
});
