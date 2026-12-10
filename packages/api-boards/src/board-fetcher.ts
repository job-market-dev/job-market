import { Context, Effect, Layer } from 'effect';
import { FetchHttpClient, HttpClient } from 'effect/http';

import { BoardFetchError } from './board-job.ts';
import type { Board } from './board-job.ts';
import { fetchGreenhouseJobs } from './greenhouse.ts';

export class BoardFetcher extends Context.Service<BoardFetcher>()(
  '@job-market/api-boards/BoardFetcher',
  {
    make: Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;

      const fetchJobs = Effect.fn('BoardFetcher.fetchJobs')(
        function* (board: Board) {
          if (board.provider === 'greenhouse')
            return yield* fetchGreenhouseJobs(board.url);
          return yield* new BoardFetchError({
            provider: board.provider,
            url: board.url,
            cause: `provider ${board.provider} is not supported`,
          });
        },
        Effect.provideService(HttpClient.HttpClient, client),
      );

      return { fetchJobs };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide(FetchHttpClient.layer),
  );
}
