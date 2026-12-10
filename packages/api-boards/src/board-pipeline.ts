import { Context, Effect, Layer } from 'effect';

import { BoardFetcher } from './board-fetcher.ts';
import { makeBoardQueries } from './board-queries.ts';
import { makeRawJobQueries } from './raw-job-queries.ts';

export type BoardPipelineRun = {
  readonly boards: number;
  readonly jobs: number;
};

export class BoardPipeline extends Context.Service<BoardPipeline>()(
  '@job-market/api-boards/BoardPipeline',
  {
    make: Effect.gen(function* () {
      const fetcher = yield* BoardFetcher;
      const boardQueries = yield* makeBoardQueries;
      const rawJobQueries = yield* makeRawJobQueries;

      const run = Effect.fn('BoardPipeline.run')(function* () {
        const enabledBoards = yield* boardQueries.listEnabled();
        const savedPerBoard = yield* Effect.forEach(
          enabledBoards,
          Effect.fn('BoardPipeline.runBoard')(function* (board) {
            const boardJobs = yield* fetcher.fetchJobs(board);
            yield* rawJobQueries.upsertForBoard(board.id, boardJobs);
            return boardJobs.length;
          }),
        );
        const summary: BoardPipelineRun = {
          boards: enabledBoards.length,
          jobs: savedPerBoard.reduce((sum, saved) => sum + saved, 0),
        };
        return summary;
      });

      return { run };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide(BoardFetcher.layer),
  );
}
