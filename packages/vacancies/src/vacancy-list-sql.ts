import { companies, vacancies } from '@job-market/database';
import type { Vacancy } from '@job-market/database';
import {
  CONTRACT_TYPES,
  WORKPLACES,
  WORK_HOURS,
} from '@job-market/database/values';
import type { SQL } from 'drizzle-orm';
import {
  and,
  arrayContains,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import { DateTime } from 'effect';

import {
  ANYWHERE_FLAGS,
  EXTRA_FLAGS,
  GRADES,
  POSTED_PERIODS,
} from './vacancy-filters.ts';
import type {
  ExtraFlag,
  PostedPeriod,
  VacancyFilters,
} from './vacancy-filters.ts';

const POSTED_DAYS: { readonly [Period in PostedPeriod]: number } = {
  '1d': 1,
  '3d': 3,
  '7d': 7,
  '30d': 30,
};

export type FilterParam = keyof VacancyFilters;

export type FilterSql = {
  readonly selected: SQL | undefined;
  readonly valueConditions: readonly (readonly [string, SQL])[];
};

export type FilterSqls = { readonly [Param in FilterParam]: FilterSql };

export function liveVacancyOf(now: DateTime.Utc): SQL | undefined {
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

export function filterSqlsOf(
  filters: VacancyFilters,
  now: DateTime.Utc,
): FilterSqls {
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
    extra: filterSqlOf(EXTRA_FLAGS, filters.extra, extraConditionOf),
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

export type VacancyPage = {
  readonly vacancies: readonly ListedVacancy[];
  readonly total: number;
};

export const listedColumns = {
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

export type FilterCounts = { readonly [value: string]: number };

export type CompanyOption = { readonly id: string; readonly name: string };

export type VacancyFacets = {
  readonly [Param in keyof VacancyFilters]: FilterCounts;
} & { readonly companies: readonly CompanyOption[] };
