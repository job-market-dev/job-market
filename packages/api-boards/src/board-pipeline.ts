import { Effect } from 'effect';

import { BoardFetcher } from './board-fetcher.ts';
import { listEnabledBoards } from './board-queries.ts';
import { upsertBoardRawJobs } from './raw-job-queries.ts';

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
