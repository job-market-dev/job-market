import { Db, rawJobs } from '@job-market/database';
import { sql } from 'drizzle-orm';
import { Cause, Clock, Effect } from 'effect';

import { BoardFetcher } from './board-fetcher.ts';
import type { Board, BoardRawJob } from './board-job.ts';
import { claimDueBoards } from './board-schedule.ts';

// Роут крона (`maxDuration` 300 с) после опроса разбирает вакансии до 240 с: 4 волны по 60 с
// таймаута модели. Опросу остаётся одна волна: все доски запуска параллельно, у каждой запрос
// с таймаутом 30 с и одна запись в `raw_jobs`.
export const BOARDS_PER_RUN = 10;
const BOARD_POLL_CONCURRENCY = BOARDS_PER_RUN;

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
  readonly failed: number;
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

const pollBoardOrLog = (board: Board & { readonly id: string }) =>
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
  );

export const runBoardPipeline = Effect.fn('runBoardPipeline')(function* () {
  const dueBoards = yield* claimDueBoards(BOARDS_PER_RUN);
  const outcomes = yield* Effect.forEach(dueBoards, pollBoardOrLog, {
    concurrency: BOARD_POLL_CONCURRENCY,
  });
  const polls = outcomes.filter((poll) => poll !== null);
  const summary: BoardPipelineRun = {
    boards: dueBoards.length,
    failed: dueBoards.length - polls.length,
    fetched: polls.reduce((sum, poll) => sum + poll.fetched, 0),
    inserted: polls.reduce((sum, poll) => sum + poll.inserted, 0),
    polls,
  };
  return summary;
});
