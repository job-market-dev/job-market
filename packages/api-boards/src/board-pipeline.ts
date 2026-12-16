import { Db, boards, rawJobs } from '@job-market/database';
import { sql } from 'drizzle-orm';
import { Cause, Clock, DateTime, Effect } from 'effect';

import { BoardFetcher } from './board-fetcher.ts';
import type { Board, BoardRawJob } from './board-job.ts';

// Крон-роут `api-boards` живёт до 300 с (`maxDuration`). Взятые доски
// опрашиваются одной волной: запрос к провайдеру ограничен 30 с, опрос с
// записью укладывается примерно в 30 с. Разбору вакансий в том же запуске
// остаётся до 240 с: 20 строк по 5 параллельно с таймаутом модели 60 с.
const BOARDS_PER_RUN = 10;
const POLL_CONCURRENCY = 10;

export const claimDueBoards = Effect.fn('claimDueBoards')(function* (
  limit: number,
) {
  const db = yield* Db;
  const now = sql`${DateTime.formatIso(yield* DateTime.now)}::timestamptz`;
  // MATERIALIZED: выбор досок с LIMIT вычисляется один раз. Подзапрос внутри
  // UPDATE планировщик может перевыполнить и взять больше `limit` досок.
  return yield* db.execute<Board & { readonly id: string }>(
    sql`
      WITH due AS MATERIALIZED (
        SELECT id, next_run_at FROM ${boards}
        WHERE enabled AND next_run_at <= ${now}
        ORDER BY next_run_at, id
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED
      ), claimed AS (
        UPDATE ${boards} AS board
        SET next_run_at = ${now} + board.interval_minutes * interval '1 minute',
          updated_at = now()
        FROM due
        WHERE board.id = due.id
        RETURNING board.id, board.provider, board.url, due.next_run_at AS due_at
      )
      SELECT id, provider, url FROM claimed ORDER BY due_at, id
    `,
    'objects',
  );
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
        Effect.annotateLogs({ boardId: board.id }),
        Effect.as(null),
      ),
    ),
  );

export const runBoardPipeline = Effect.fn('runBoardPipeline')(function* () {
  const dueBoards = yield* claimDueBoards(BOARDS_PER_RUN);
  const outcomes = yield* Effect.forEach(dueBoards, pollBoardOrLog, {
    concurrency: POLL_CONCURRENCY,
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
