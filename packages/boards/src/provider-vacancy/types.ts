import type { ProviderVacancy } from '@job-market/database';

export type ProviderVacancyToParse = Pick<
  ProviderVacancy,
  | 'id'
  | 'status'
  | 'vacancyId'
  | 'contentHash'
  | 'url'
  | 'title'
  | 'locations'
  | 'workplace'
  | 'salaryMin'
  | 'salaryMax'
  | 'salaryCurrency'
  | 'salaryPeriod'
  | 'content'
  | 'publishedAt'
  | 'expiresAt'
  | 'closedAt'
> & {
  readonly boardName: string;
  readonly companyId: string;
  readonly companyName: string;
};

export type ParsedProviderVacancy = {
  readonly vacancyId: string;
  readonly content: string;
};

type PendingProviderVacancy = {
  readonly id: string;
  readonly contentHash: string;
};

export type UpsertedProviderVacancies = {
  readonly inserted: number;
  readonly changed: number;
  readonly pending: readonly PendingProviderVacancy[];
  readonly reopenedVacancyIds: readonly string[];
};

export type ClosedProviderVacancies = {
  readonly closed: number;
  readonly vacancyIds: readonly string[];
};
