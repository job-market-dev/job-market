export const CONNECTORS = [
  'open-telegram',
  'linkedin',
  'greenhouse',
  'ashby',
] as const;
export type Connector = (typeof CONNECTORS)[number];

export const PUBLICATION_STATUSES = [
  'pending',
  'processing',
  'vacancy',
  'not_vacancy',
  'duplicate',
  'failed',
] as const;
export type PublicationStatus = (typeof PUBLICATION_STATUSES)[number];

export const LINK_STATUSES = [
  'read',
  'no_data',
  'failed',
  'unsupported',
  'over_limit',
] as const;
export type LinkStatus = (typeof LINK_STATUSES)[number];

export const NOT_VACANCY_REASONS = ['empty', 'trash'] as const;
export type NotVacancyReason = (typeof NOT_VACANCY_REASONS)[number];

export const SOURCE_RUN_STATUSES = ['done', 'more', 'failed'] as const;
export type SourceRunStatus = (typeof SOURCE_RUN_STATUSES)[number];

export const COMPANY_KEY_KINDS = ['domain', 'linkedin', 'name'] as const;
export type CompanyKeyKind = (typeof COMPANY_KEY_KINDS)[number];

export const GEO_ALIAS_SOURCES = ['geonames', 'manual'] as const;
export type GeoAliasSource = (typeof GEO_ALIAS_SOURCES)[number];

export const POST_SOURCES = ['linkedin', 'telegram'] as const;
export type PostSource = (typeof POST_SOURCES)[number];

export const EVENT_KINDS = [
  'publication',
  'vacancy',
  'parse_error',
  'link_error',
  'duplicate',
  'vacancy_duplicate',
  'not_vacancy',
  'extraction_error',
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const WORKPLACES = ['remote', 'hybrid', 'onsite'] as const;
export type Workplace = (typeof WORKPLACES)[number];

export const HIRING_PARTIES = ['employer', 'agency', 'unknown'] as const;
export type HiringParty = (typeof HIRING_PARTIES)[number];

export const SENIORITIES = [
  'intern',
  'junior',
  'middle',
  'senior',
  'lead',
  'principal',
] as const;
export type Seniority = (typeof SENIORITIES)[number];

export const EMPLOYMENT_TYPES = [
  'full_time',
  'part_time',
  'contract',
  'freelance',
  'internship',
] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

export const SALARY_PERIODS = ['year', 'month', 'day', 'hour'] as const;
export type SalaryPeriod = (typeof SALARY_PERIODS)[number];

export const LANGUAGE_LEVELS = [
  'A1',
  'A2',
  'B1',
  'B2',
  'C1',
  'C2',
  'native',
] as const;
export type LanguageLevel = (typeof LANGUAGE_LEVELS)[number];

export const VACANCY_SCHEMA_VERSIONS = [1, 2] as const;
export type VacancySchemaVersion = (typeof VACANCY_SCHEMA_VERSIONS)[number];

export const LOCATION_ROLES = ['office', 'hiring'] as const;
export type LocationRole = (typeof LOCATION_ROLES)[number];

export const RESOLUTIONS = [
  'resolved',
  'partial',
  'not_found',
  'ambiguous',
] as const;
export type Resolution = (typeof RESOLUTIONS)[number];

export type VacancyApply = {
  readonly urls: readonly string[];
  readonly emails: readonly string[];
  readonly directMessage: boolean;
};

export type VacancyLanguage = {
  readonly code: string;
  readonly level: LanguageLevel | null;
};
