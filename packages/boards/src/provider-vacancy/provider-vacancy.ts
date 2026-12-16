import { createHash } from 'node:crypto';

import { providerVacancies } from '@job-market/database';
import type { ProviderVacancy } from '@job-market/database';
import { createSelectSchema } from 'drizzle-orm/effect-schema';
import { Schema, Struct } from 'effect';

export const NewProviderVacancy = createSelectSchema(
  providerVacancies,
).mapFields(
  Struct.pick([
    'externalId',
    'url',
    'title',
    'locations',
    'workplace',
    'salaryMin',
    'salaryMax',
    'salaryCurrency',
    'salaryPeriod',
    'content',
    'publishedAt',
    'expiresAt',
    'raw',
    'contentHash',
  ]),
);

type HashedFields = Omit<
  typeof NewProviderVacancy.Type,
  'externalId' | 'raw' | 'contentHash'
>;

export function contentHashOf(job: HashedFields): string {
  const hashedFields = [
    job.url,
    job.title,
    job.locations,
    job.content,
    job.publishedAt.toISOString(),
    job.expiresAt?.toISOString() ?? null,
    job.workplace,
    job.salaryMin === null &&
    job.salaryMax === null &&
    job.salaryCurrency === null &&
    job.salaryPeriod === null
      ? null
      : [job.salaryMin, job.salaryMax, job.salaryCurrency, job.salaryPeriod],
  ];
  return createHash('sha256')
    .update(JSON.stringify(hashedFields))
    .digest('hex');
}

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

export class ProviderVacancyAlreadyParsed extends Schema.TaggedError<ProviderVacancyAlreadyParsed>()(
  'ProviderVacancyAlreadyParsed',
  { providerVacancyId: Schema.String },
) {}
