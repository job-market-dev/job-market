import { createHash } from 'node:crypto';

import type { NewProviderVacancy } from './schemas.ts';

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
