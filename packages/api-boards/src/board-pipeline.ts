import { Db, boards, rawJobs } from '@job-market/database';
import { eq, sql } from 'drizzle-orm';
import { Effect } from 'effect';

import { BoardFetcher } from './board-fetcher.ts';
import type { BoardRawJob } from './board-job.ts';

const listEnabledBoards = Effect.fn('listEnabledBoards')(function* () {
  const db = yield* Db;
  return yield* db
    .select({ id: boards.id, provider: boards.provider, url: boards.url })
    .from(boards)
    .where(eq(boards.enabled, true))
    .orderBy(boards.createdAt, boards.id);
});

const upsertBoardRawJobs = Effect.fn('upsertBoardRawJobs')(function* (
  boardId: string,
  jobs: readonly (typeof BoardRawJob.Type)[],
) {
  if (jobs.length === 0) return;
  const db = yield* Db;
  yield* db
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
    });
});

export type BoardPipelineRun = {
  readonly boards: number;
  readonly jobs: number;
};

export const runBoardPipeline = Effect.fn('runBoardPipeline')(function* () {
  const fetcher = yield* BoardFetcher;
  const enabledBoards = yield* listEnabledBoards();
  const savedPerBoard = yield* Effect.forEach(
    enabledBoards,
    Effect.fn('runBoard')(function* (board) {
      const boardJobs = yield* fetcher.fetchJobs(board);
      yield* upsertBoardRawJobs(board.id, boardJobs);
      return boardJobs.length;
    }),
  );
  const summary: BoardPipelineRun = {
    boards: enabledBoards.length,
    jobs: savedPerBoard.reduce((sum, saved) => sum + saved, 0),
  };
  return summary;
});
