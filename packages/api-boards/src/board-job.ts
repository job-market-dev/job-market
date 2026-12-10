import { createHash } from 'node:crypto';

import { rawJobs } from '@job-market/database';
import type { BoardRow } from '@job-market/database';
import { BOARD_PROVIDERS } from '@job-market/database/values';
import { createSelectSchema } from 'drizzle-orm/effect-schema';
import { Schema, Struct } from 'effect';

export type Board = Pick<BoardRow, 'provider' | 'url'>;

export const BoardRawJob = createSelectSchema(rawJobs).mapFields(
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
  typeof BoardRawJob.Type,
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

export class BoardFetchError extends Schema.TaggedError<BoardFetchError>()(
  'BoardFetchError',
  {
    provider: Schema.Literals(BOARD_PROVIDERS),
    url: Schema.String,
    cause: Schema.Defect(),
  },
) {}
