import type { Vacancy } from '@job-market/database';
import type {
  ContractType,
  SalarySource,
  VacancySource,
  WorkHours,
  Workplace,
} from '@job-market/database/values';

import type {
  ANYWHERE_FLAGS,
  EXTRA_FLAGS,
  GRADES,
  POSTED_PERIODS,
  SEARCH_SCOPES,
  SEARCH_SORTS,
} from './constants.ts';
import type { VacancyFields } from './schemas.ts';

export type NewVacancy = {
  readonly source: VacancySource;
  readonly sourceUrl: string;
  readonly sourceName: string;
  readonly postedAt: Date;
  readonly expiresAt: Date | null;
  readonly companyId: string | null;
  readonly salarySource: SalarySource | null;
  readonly sourceDescription: string;
  readonly fields: VacancyFields;
};

export type OccupationLeaf = {
  readonly id: string;
  readonly path: readonly string[];
  readonly description: string;
};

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
> & { readonly titleParts: readonly TitlePart[] };

export type TitlePart = { readonly text: string; readonly match: boolean };

export type SearchScope = (typeof SEARCH_SCOPES)[number];

export type SearchSort = (typeof SEARCH_SORTS)[number];

export type SearchQuery = {
  readonly q: string;
  readonly in: SearchScope;
  readonly sort: SearchSort;
};

export type VacancyPage = {
  readonly vacancies: readonly ListedVacancy[];
  readonly total: number;
};

export type FilterCounts = { readonly [value: string]: number };

export type CompanyOption = { readonly id: string; readonly name: string };

export type VacancyFacets = {
  readonly [Param in keyof VacancyFilters]: FilterCounts;
} & { readonly companies: readonly CompanyOption[] };

export type PostedPeriod = (typeof POSTED_PERIODS)[number];

export type Grade = (typeof GRADES)[number];

export type AnywhereFlag = (typeof ANYWHERE_FLAGS)[number];

export type ExtraFlag = (typeof EXTRA_FLAGS)[number];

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
