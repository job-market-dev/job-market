import { Context, Effect, Layer } from 'effect';
import { FetchHttpClient, HttpClient } from 'effect/http';

import { fetchAshbyJobs } from './ashby.ts';
import type { Board } from './board-job.ts';
import { fetchGreenhouseJobs } from './greenhouse.ts';

const PROVIDER_FETCHERS = {
  greenhouse: fetchGreenhouseJobs,
  ashby: fetchAshbyJobs,
} satisfies Record<Board['provider'], unknown>;

export class BoardFetcher extends Context.Service<BoardFetcher>()(
  '@job-market/api-boards/BoardFetcher',
  {
    make: Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;

      const fetchJobs = Effect.fn('BoardFetcher.fetchJobs')(
        function* (board: Board) {
          return yield* PROVIDER_FETCHERS[board.provider](board.url);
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
