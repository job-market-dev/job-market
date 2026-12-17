import { SENIORITIES } from '@job-market/database/values';
import type {
  ContractType,
  WorkHours,
  Workplace,
} from '@job-market/database/values';

export const POSTED_PERIODS = ['1d', '3d', '7d', '30d'] as const;
export type PostedPeriod = (typeof POSTED_PERIODS)[number];

export const GRADES = [...SENIORITIES, 'unknown'] as const;
export type Grade = (typeof GRADES)[number];

export const ANYWHERE_FLAGS = ['1'] as const;
export type AnywhereFlag = (typeof ANYWHERE_FLAGS)[number];

export const EXTRA_FLAGS = [
  'relocation',
  'visa',
  'equity',
  'no_agency',
] as const;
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
