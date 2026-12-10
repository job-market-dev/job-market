import { Db, boards } from '@job-market/database';
import { eq } from 'drizzle-orm';
import { Effect } from 'effect';

import { BoardFetcher } from './board-fetcher.ts';
import { upsertBoardRawJobs } from './raw-job-queries.ts';

const listEnabledBoards = Effect.fn('listEnabledBoards')(function* () {
  const db = yield* Db;
  return yield* db
    .select({ id: boards.id, provider: boards.provider, url: boards.url })
    .from(boards)
    .where(eq(boards.enabled, true))
    .orderBy(boards.createdAt, boards.id);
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
