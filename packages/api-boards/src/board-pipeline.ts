import { Db, boards, rawJobs } from '@job-market/database';
import { and, eq, inArray, lte, sql } from 'drizzle-orm';
import { Cause, Clock, DateTime, Effect } from 'effect';

import { BoardFetcher } from './board-fetcher.ts';
import type { Board, BoardRawJob } from './board-job.ts';

const BOARDS_PER_RUN = 10;
const POLL_CONCURRENCY = 10;

export const claimDueBoards = Effect.fn('claimDueBoards')(function* (
  limit: number,
) {
  const db = yield* Db;
  const now = DateTime.toDateUtc(yield* DateTime.now);
  const dueBoardIds = db
    .select({ id: boards.id })
    .from(boards)
    .where(and(eq(boards.enabled, true), lte(boards.nextRunAt, now)))
    .orderBy(boards.nextRunAt, boards.id)
    .limit(limit)
    .for('update', { skipLocked: true });
  return yield* db
    .update(boards)
    .set({
      nextRunAt: sql`${now.toISOString()}::timestamptz + ${boards.intervalMinutes} * interval '1 minute'`,
    })
    .where(inArray(boards.id, dueBoardIds))
    .returning({ id: boards.id, provider: boards.provider, url: boards.url });
});

const upsertBoardRawJobs = Effect.fn('upsertBoardRawJobs')(function* (
  boardId: string,
  jobs: readonly (typeof BoardRawJob.Type)[],
) {
  if (jobs.length === 0) return 0;
  const db = yield* Db;
  const rows = yield* db
    .insert(rawJobs)
    .values(
      jobs.map((job) => ({ ...job, boardId, locations: [...job.locations] })),
    )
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
    })
    .returning({ inserted: sql<boolean>`xmax = 0` });
  return rows.filter((row) => row.inserted).length;
});

export type BoardPoll = {
  readonly boardId: string;
  readonly provider: string;
  readonly url: string;
  readonly fetched: number;
  readonly inserted: number;
  readonly durationMs: number;
};

export type BoardPipelineRun = {
  readonly boards: number;
  readonly failedBoards: number;
  readonly fetched: number;
  readonly inserted: number;
  readonly polls: readonly BoardPoll[];
};

const pollBoard = Effect.fn('pollBoard')(function* (
  board: Board & { readonly id: string },
) {
  const fetcher = yield* BoardFetcher;
  const startedAt = yield* Clock.currentTimeMillis;
  const boardJobs = yield* fetcher.fetchJobs(board);
  const inserted = yield* upsertBoardRawJobs(board.id, boardJobs);
  const poll: BoardPoll = {
    boardId: board.id,
    provider: board.provider,
    url: board.url,
    fetched: boardJobs.length,
    inserted,
    durationMs: (yield* Clock.currentTimeMillis) - startedAt,
  };
  yield* Effect.logInfo('API board polled').pipe(Effect.annotateLogs(poll));
  return poll;
});

export const runBoardPipeline = Effect.fn('runBoardPipeline')(function* () {
  const dueBoards = yield* claimDueBoards(BOARDS_PER_RUN);
  const outcomes = yield* Effect.forEach(
    dueBoards,
    (board) =>
      pollBoard(board).pipe(
        Effect.catch((error) =>
          Effect.logError('API board poll failed', Cause.fail(error)).pipe(
            Effect.annotateLogs({
              boardId: board.id,
              provider: board.provider,
              url: board.url,
            }),
            Effect.as(null),
          ),
        ),
      ),
    { concurrency: POLL_CONCURRENCY },
  );
  const polls = outcomes.filter((poll) => poll !== null);
  const summary: BoardPipelineRun = {
    boards: polls.length,
    failedBoards: outcomes.length - polls.length,
    fetched: polls.reduce((sum, poll) => sum + poll.fetched, 0),
    inserted: polls.reduce((sum, poll) => sum + poll.inserted, 0),
    polls,
  };
  return summary;
});
