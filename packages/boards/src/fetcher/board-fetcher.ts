import type { Board } from '@job-market/database';
import { Context, Effect, Layer } from 'effect';
import { FetchHttpClient, HttpClient } from 'effect/http';

import { ProviderVacancyQueue } from '../parser/provider-vacancy-queue.ts';
import { ProviderVacancies } from '../provider-vacancy/provider-vacancies.ts';
import { fetchBoardVacancies } from './providers.ts';

const QUEUE_SEND_CONCURRENCY = 10;

export type BoardFetch = {
  readonly fetched: number;
  readonly inserted: number;
  readonly queued: number;
};

export class BoardFetcher extends Context.Service<BoardFetcher>()(
  '@job-market/boards/BoardFetcher',
  {
    make: Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      const providerVacancies = yield* ProviderVacancies;
      const queue = yield* ProviderVacancyQueue;

      const run = Effect.fn('BoardFetcher.run')(function* (board: Board) {
        const vacancies = yield* fetchBoardVacancies(board).pipe(
          Effect.provideService(HttpClient.HttpClient, client),
        );
        const { inserted, pendingIds } = yield* providerVacancies.upsert(
          board.id,
          vacancies,
        );
        yield* Effect.forEach(pendingIds, (id) => queue.send(id), {
          concurrency: QUEUE_SEND_CONCURRENCY,
          discard: true,
        });
        const fetch: BoardFetch = {
          fetched: vacancies.length,
          inserted,
          queued: pendingIds.length,
        };
        return fetch;
      });

      return { run };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide([FetchHttpClient.layer, ProviderVacancies.layer]),
  );
}
