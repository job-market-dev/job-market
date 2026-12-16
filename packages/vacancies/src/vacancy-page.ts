import { Db, companies, vacancies } from '@job-market/database';
import type { Vacancy } from '@job-market/database';
import {
  CONTRACT_TYPES,
  SENIORITIES,
  WORKPLACES,
  WORK_HOURS,
} from '@job-market/database/values';
import type {
  ContractType,
  Seniority,
  WorkHours,
  Workplace,
} from '@job-market/database/values';
import type { SQL } from 'drizzle-orm';
import {
  and,
  arrayContains,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import { DateTime, Effect, Record } from 'effect';

const POSTED_DAYS = { '1d': 1, '3d': 3, '7d': 7, '30d': 30 } as const;

export type PostedPeriod = keyof typeof POSTED_DAYS;

const POSTED_PERIODS: readonly PostedPeriod[] = ['1d', '3d', '7d', '30d'];

export type Grade = Seniority | 'unknown';

const GRADES: readonly Grade[] = [...SENIORITIES, 'unknown'];

export type AnywhereFlag = '1';

const ANYWHERE_FLAGS: readonly AnywhereFlag[] = ['1'];

export type ExtraFlag = 'relocation' | 'visa' | 'equity' | 'no_agency';

const EXTRA_FLAGS: readonly ExtraFlag[] = [
  'relocation',
  'visa',
  'equity',
  'no_agency',
];

export type VacancyFilters = {
  readonly grade: readonly Grade[];
  readonly workplace: readonly Workplace[];
  readonly anywhere: readonly AnywhereFlag[];
  readonly hours: readonly WorkHours[];
  readonly contract: readonly ContractType[];
  readonly company: readonly string[];
  readonly posted: readonly PostedPeriod[];
  readonly extra: readonly ExtraFlag[];
};

type FilterParam = keyof VacancyFilters;

type FilterSql = {
  readonly selected: SQL | undefined;
  readonly valueConditions: readonly (readonly [string, SQL])[];
};

type FilterSqls = { readonly [Param in FilterParam]: FilterSql };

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

function everyFilterSqlOf<Value extends string>(
  values: readonly Value[],
  selected: readonly Value[],
  conditionOf: (value: Value) => SQL,
): FilterSql {
  return {
    selected: and(...selected.map((value) => conditionOf(value))),
    valueConditions: values.map((value) => [
      value,
      and(
        conditionOf(value),
        ...selected
          .filter((other) => other !== value)
          .map((other) => conditionOf(other)),
      ) ?? conditionOf(value),
    ]),
  };
}

function extraConditionOf(flag: ExtraFlag): SQL {
  switch (flag) {
    case 'relocation': {
      return eq(vacancies.relocation, true);
    }
    case 'visa': {
      return eq(vacancies.visaSponsorship, true);
    }
    case 'equity': {
      return eq(vacancies.equity, true);
    }
    case 'no_agency': {
      return ne(vacancies.hiringParty, 'agency');
    }
  }
}

function companySqlOf(
  companyIds: readonly string[],
  now: DateTime.Utc,
): FilterSql {
  if (companyIds.length === 0)
    return { selected: undefined, valueConditions: [] };
  return {
    selected: or(
      inArray(vacancies.companyId, companyIds),
      sql`not exists (select 1 from ${vacancies} where ${and(liveVacancyOf(now), inArray(vacancies.companyId, companyIds))})`,
    ),
    valueConditions: [],
  };
}

function filterSqlsOf(filters: VacancyFilters, now: DateTime.Utc): FilterSqls {
  return {
    grade: filterSqlOf(GRADES, filters.grade, (grade) =>
      grade === 'unknown'
        ? sql`cardinality(${vacancies.seniorities}) = 0`
        : arrayContains(vacancies.seniorities, [grade]),
    ),
    workplace: filterSqlOf(WORKPLACES, filters.workplace, (workplace) =>
      eq(vacancies.workplace, workplace),
    ),
    anywhere: filterSqlOf(ANYWHERE_FLAGS, filters.anywhere, () =>
      eq(vacancies.isRemoteFromAnywhere, true),
    ),
    hours: filterSqlOf(WORK_HOURS, filters.hours, (hours) =>
      arrayContains(vacancies.workHours, [hours]),
    ),
    contract: filterSqlOf(CONTRACT_TYPES, filters.contract, (contract) =>
      arrayContains(vacancies.contractTypes, [contract]),
    ),
    company: companySqlOf(filters.company, now),
    posted: filterSqlOf(POSTED_PERIODS, filters.posted, (period) =>
      gte(
        vacancies.postedAt,
        DateTime.toDate(DateTime.subtract(now, { days: POSTED_DAYS[period] })),
      ),
    ),
    extra: everyFilterSqlOf(EXTRA_FLAGS, filters.extra, extraConditionOf),
  };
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

export type CompanyOption = { readonly id: string; readonly name: string };

export type VacancyFacets = {
  readonly [Param in keyof VacancyFilters]: FilterCounts;
} & { readonly companies: readonly CompanyOption[] };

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

export const loadVacancyFacets = Effect.fn('loadVacancyFacets')(function* (
  filters: VacancyFilters,
  now: DateTime.Utc,
) {
  const filterSqls = filterSqlsOf(filters, now);
  const live = liveVacancyOf(now);
  const otherFiltersOf = (param: FilterParam): SQL | undefined =>
    and(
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
  const facets: VacancyFacets = {
    ...counts,
    company: Object.fromEntries(
      companyCounts.map(({ id, vacancyCount }) => [id, vacancyCount]),
    ),
    companies: companyCounts.map(({ id, name }) => ({ id, name })),
  };
  return facets;
});
