import { Db, rawJobs } from '@job-market/database';
import type { NewRawJobRow } from '@job-market/database';
import { sql } from 'drizzle-orm';
import { Effect } from 'effect';

import type { BoardJob } from './board-job.ts';

function toRawJobRow(boardId: string, job: BoardJob): NewRawJobRow {
  return {
    boardId,
    externalId: job.externalId,
    url: job.url,
    title: job.title,
    locations: [...job.locations],
    workplace: job.workplace,
    salaryMin: job.salary?.min ?? null,
    salaryMax: job.salary?.max ?? null,
    salaryCurrency: job.salary?.currency ?? null,
    salaryPeriod: job.salary?.period ?? null,
    content: job.content,
    publishedAt: job.publishedAt,
    expiresAt: job.expiresAt,
    raw: job.raw,
    contentHash: job.contentHash,
  };
}

export const makeRawJobQueries = Effect.gen(function* () {
  const db = yield* Db;

  const upsertForBoard = Effect.fn('RawJobQueries.upsertForBoard')(function* (
    boardId: string,
    jobs: readonly BoardJob[],
  ) {
    if (jobs.length === 0) return;
    yield* db
      .insert(rawJobs)
      .values(jobs.map((job) => toRawJobRow(boardId, job)))
      .onConflictDoUpdate({
        target: [rawJobs.boardId, rawJobs.externalId],
        set: {
          url: sql`excluded.url`,
          title: sql`excluded.title`,
          locations: sql`excluded.locations`,
          workplace: sql`excluded.workplace`,
          salaryMin: sql`excluded.salary_min`,
          salaryMax: sql`excluded.salary_max`,
          salaryCurrency: sql`excluded.salary_currency`,
          salaryPeriod: sql`excluded.salary_period`,
          content: sql`excluded.content`,
          publishedAt: sql`excluded.published_at`,
          expiresAt: sql`excluded.expires_at`,
          raw: sql`excluded.raw`,
          contentHash: sql`excluded.content_hash`,
          updatedAt: sql`now()`,
        },
      });
  });

  return { upsertForBoard };
});
