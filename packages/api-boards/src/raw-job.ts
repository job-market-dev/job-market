import { Db, boards, companies, rawJobs } from '@job-market/database';
import type { SalaryPeriod, Workplace } from '@job-market/database/values';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { Cause, Effect, Schema } from 'effect';

export type ClaimedRawJob = {
  readonly id: string;
  readonly url: string;
  readonly title: string;
  readonly locations: readonly string[];
  readonly workplace: Workplace | null;
  readonly salaryMin: number | null;
  readonly salaryMax: number | null;
  readonly salaryCurrency: string | null;
  readonly salaryPeriod: SalaryPeriod | null;
  readonly content: string;
  readonly publishedAt: Date;
  readonly expiresAt: Date | null;
  readonly boardName: string;
  readonly companyId: string;
  readonly companyName: string;
};

export class RawJobAlreadyParsed extends Schema.TaggedError<RawJobAlreadyParsed>()(
  'RawJobAlreadyParsed',
  {},
) {}

export const listPendingRawJobs = Effect.fn('listPendingRawJobs')(function* (
  limit: number,
) {
  const db = yield* Db;
  const rows: readonly ClaimedRawJob[] = yield* db
    .select({
      id: rawJobs.id,
      url: rawJobs.url,
      title: rawJobs.title,
      locations: rawJobs.locations,
      workplace: rawJobs.workplace,
      salaryMin: rawJobs.salaryMin,
      salaryMax: rawJobs.salaryMax,
      salaryCurrency: rawJobs.salaryCurrency,
      salaryPeriod: rawJobs.salaryPeriod,
      content: rawJobs.content,
      publishedAt: rawJobs.publishedAt,
      expiresAt: rawJobs.expiresAt,
      boardName: boards.name,
      companyId: boards.companyId,
      companyName: companies.name,
    })
    .from(rawJobs)
    .innerJoin(boards, eq(boards.id, rawJobs.boardId))
    .innerJoin(companies, eq(companies.id, boards.companyId))
    .where(
      and(
        eq(rawJobs.status, 'pending'),
        isNull(rawJobs.vacancyId),
        isNull(rawJobs.closedAt),
      ),
    )
    .orderBy(asc(rawJobs.createdAt), asc(rawJobs.id))
    .limit(limit);
  return rows;
});

export const linkRawJob = Effect.fn('linkRawJob')(function* (
  rawJobId: string,
  vacancyId: string,
) {
  const db = yield* Db;
  const linked = yield* db
    .update(rawJobs)
    .set({
      vacancyId,
      status: 'done',
      attempts: sql`${rawJobs.attempts} + 1`,
      processedAt: sql`now()`,
      updatedAt: sql`now()`,
    })
    .where(
      and(
        eq(rawJobs.id, rawJobId),
        eq(rawJobs.status, 'pending'),
        isNull(rawJobs.vacancyId),
      ),
    )
    .returning({ id: rawJobs.id });
  if (linked.length === 0) return yield* new RawJobAlreadyParsed();
});

export type RawJobOutcome = 'done' | 'failed' | 'skipped';

export const markRawJobFailed = Effect.fn('markRawJobFailed')(function* (
  rawJobId: string,
  error: Error,
) {
  yield* Effect.logWarning('API raw job parse failed', Cause.fail(error)).pipe(
    Effect.annotateLogs({ rawJobId }),
  );
  const db = yield* Db;
  const marked = yield* db
    .update(rawJobs)
    .set({
      status: 'failed',
      lastError: error.message,
      attempts: sql`${rawJobs.attempts} + 1`,
      processedAt: sql`now()`,
      updatedAt: sql`now()`,
    })
    .where(and(eq(rawJobs.id, rawJobId), eq(rawJobs.status, 'pending')))
    .returning({ id: rawJobs.id });
  const outcome: RawJobOutcome = marked.length > 0 ? 'failed' : 'skipped';
  return outcome;
});
