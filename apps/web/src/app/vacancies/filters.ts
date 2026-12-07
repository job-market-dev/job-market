import {
  EMPLOYMENT_TYPES,
  HIRING_PARTIES,
  SALARY_PERIODS,
  SENIORITIES,
  WORKPLACES,
} from '@job-market/db/values';
import type {
  EmploymentType,
  Seniority,
  Workplace,
} from '@job-market/db/values';
import { parsePlaceKey } from '@job-market/geo';
import type { PlaceRef } from '@job-market/geo';

export type HiringParty = (typeof HIRING_PARTIES)[number];
export type SalaryPeriod = (typeof SALARY_PERIODS)[number];

export const APPLY_METHODS = ['url', 'email', 'dm'] as const;
export type ApplyMethod = (typeof APPLY_METHODS)[number];

export const PLACE_MODES = ['work', 'office'] as const;
export type PlaceMode = (typeof PLACE_MODES)[number];

export const POSTED_WITHIN_DAYS = [1, 3, 7, 14, 30, 90] as const;

export const SALARY_TAXES = ['gross', 'net'] as const;
export type SalaryTax = (typeof SALARY_TAXES)[number];

export type VacancyFilters = {
  readonly q: string;
  readonly occupations: readonly string[];
  readonly seniorities: readonly Seniority[];
  readonly experienceYears: number | null;
  readonly workplaces: readonly Workplace[];
  readonly remoteFromAnywhere: boolean;
  readonly place: PlaceRef | null;
  readonly placeMode: PlaceMode;
  readonly employmentTypes: readonly EmploymentType[];
  readonly hiringParties: readonly HiringParty[];
  readonly companyId: string | null;
  readonly skills: readonly string[];
  readonly languages: readonly string[];
  readonly withSalary: boolean;
  readonly salaryFrom: number | null;
  readonly salaryCurrency: string | null;
  readonly salaryPeriod: SalaryPeriod | null;
  readonly salaryTax: SalaryTax | null;
  readonly equity: boolean;
  readonly relocation: boolean;
  readonly visaSponsorship: boolean;
  readonly applyMethods: readonly ApplyMethod[];
  readonly platforms: readonly string[];
  readonly postedWithinDays: number | null;
  readonly page: number;
};

export const EMPTY_FILTERS: VacancyFilters = {
  q: '',
  occupations: [],
  seniorities: [],
  experienceYears: null,
  workplaces: [],
  remoteFromAnywhere: false,
  place: null,
  placeMode: 'work',
  employmentTypes: [],
  hiringParties: [],
  companyId: null,
  skills: [],
  languages: [],
  withSalary: false,
  salaryFrom: null,
  salaryCurrency: null,
  salaryPeriod: null,
  salaryTax: null,
  equity: false,
  relocation: false,
  visaSponsorship: false,
  applyMethods: [],
  platforms: [],
  postedWithinDays: null,
  page: 1,
};

export type SearchParams = Readonly<
  Record<string, string | readonly string[] | undefined>
>;

function list(params: SearchParams, name: string): string[] {
  const raw = params[name];
  const values = raw === undefined ? [] : typeof raw === 'string' ? [raw] : raw;
  return [
    ...new Set(
      values.flatMap((value) => value.split(',')).map((value) => value.trim()),
    ),
  ].filter((value) => value !== '');
}

function single(params: SearchParams, name: string): string {
  return list(params, name)[0] ?? '';
}

function oneOf<T extends string>(
  allowed: readonly T[],
  value: string,
): value is T {
  return (allowed as readonly string[]).includes(value);
}

function listOf<T extends string>(
  params: SearchParams,
  name: string,
  allowed: readonly T[],
): T[] {
  return list(params, name).filter((value): value is T =>
    oneOf(allowed, value),
  );
}

function integer(
  params: SearchParams,
  name: string,
  min: number,
  max: number,
): number | null {
  const value = Number(single(params, name));
  if (single(params, name) === '' || !Number.isInteger(value)) return null;
  return value >= min && value <= max ? value : null;
}

function flag(params: SearchParams, name: string): boolean {
  return single(params, name) === '1';
}

const OCCUPATION_ID = /^[a-z][a-z0-9_]*$/u;
const LANGUAGE_CODE = /^[a-z]{2}$/u;
const CURRENCY_CODE = /^[A-Z]{3}$/u;
const PLATFORM_ID = /^[a-z0-9-]+$/u;

export function parseFilters(params: SearchParams): VacancyFilters {
  const placeKey = single(params, 'place');
  const place = placeKey === '' ? null : parsePlaceKey(placeKey);
  const placeMode = single(params, 'placeMode');
  const salaryTax = single(params, 'salaryTax');
  const salaryPeriod = single(params, 'salaryPeriod');
  const currency = single(params, 'salaryCurrency').toUpperCase();
  const posted = integer(params, 'posted', 1, 365);
  return {
    q: single(params, 'q'),
    occupations: list(params, 'occupation').filter((id) =>
      OCCUPATION_ID.test(id),
    ),
    seniorities: listOf(params, 'seniority', SENIORITIES),
    experienceYears: integer(params, 'experience', 0, 30),
    workplaces: listOf(params, 'workplace', WORKPLACES),
    remoteFromAnywhere: flag(params, 'anywhere'),
    place: place?.kind === 'anywhere' ? null : (place ?? null),
    placeMode: oneOf(PLACE_MODES, placeMode) ? placeMode : 'work',
    employmentTypes: listOf(params, 'employment', EMPLOYMENT_TYPES),
    hiringParties: listOf(params, 'hiring', HIRING_PARTIES),
    companyId:
      single(params, 'company') === '' ? null : single(params, 'company'),
    skills: list(params, 'skill'),
    languages: list(params, 'language')
      .map((code) => code.toLowerCase())
      .filter((code) => LANGUAGE_CODE.test(code)),
    withSalary: flag(params, 'withSalary'),
    salaryFrom: integer(params, 'salaryFrom', 1, 1_000_000_000),
    salaryCurrency: CURRENCY_CODE.test(currency) ? currency : null,
    salaryPeriod: oneOf(SALARY_PERIODS, salaryPeriod) ? salaryPeriod : null,
    salaryTax: oneOf(SALARY_TAXES, salaryTax) ? salaryTax : null,
    equity: flag(params, 'equity'),
    relocation: flag(params, 'relocation'),
    visaSponsorship: flag(params, 'visa'),
    applyMethods: listOf(params, 'apply', APPLY_METHODS),
    platforms: list(params, 'platform').filter((id) => PLATFORM_ID.test(id)),
    postedWithinDays: posted,
    page: integer(params, 'page', 1, 10_000) ?? 1,
  };
}

export function countActiveFilters(filters: VacancyFilters): number {
  const { q: _q, page: _page, placeMode: _placeMode, ...rest } = filters;
  let active = 0;
  for (const value of Object.values(rest)) {
    const empty = Array.isArray(value)
      ? value.length === 0
      : value === null || value === false || value === '';
    if (!empty) active += 1;
  }
  return active;
}
