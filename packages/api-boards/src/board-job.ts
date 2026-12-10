import { createHash } from 'node:crypto';

import type { BoardRow } from '@job-market/database';
import { BOARD_PROVIDERS } from '@job-market/database/values';
import type { SalaryPeriod, Workplace } from '@job-market/database/values';
import { Schema } from 'effect';

export type Board = Pick<BoardRow, 'provider' | 'url'>;

type BoardJobSalary = {
  readonly min: number | null;
  readonly max: number | null;
  readonly currency: string | null;
  readonly period: SalaryPeriod | null;
};

export type BoardJob = {
  readonly externalId: string;
  readonly url: string;
  readonly title: string;
  readonly locations: readonly string[];
  readonly content: string;
  readonly publishedAt: Date;
  readonly expiresAt: Date | null;
  readonly closed: boolean;
  readonly workplace: Workplace | null;
  readonly salary: BoardJobSalary | null;
  readonly raw: unknown;
  readonly contentHash: string;
};

export type BoardJobFields = Omit<BoardJob, 'raw' | 'contentHash'>;

export function contentHashOf(job: BoardJobFields): string {
  const hashedFields = [
    job.url,
    job.title,
    job.locations,
    job.content,
    job.publishedAt.toISOString(),
    job.expiresAt?.toISOString() ?? null,
    job.workplace,
    job.salary === null
      ? null
      : [
          job.salary.min,
          job.salary.max,
          job.salary.currency,
          job.salary.period,
        ],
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
