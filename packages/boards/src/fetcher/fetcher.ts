import type { Board } from '@job-market/database';
import { Context, Effect, Layer } from 'effect';
import { FetchHttpClient, HttpClient } from 'effect/http';

import { Queue } from '../parser/queue.ts';
import { ProviderVacancies } from '../provider-vacancy/provider-vacancies.ts';
import { fetchBoardVacancies } from './providers.ts';

const QUEUE_SEND_CONCURRENCY = 10;

export type BoardFetch = {
  readonly fetched: number;
  readonly inserted: number;
  readonly changed: number;
  readonly queued: number;
};

export class Fetcher extends Context.Service<Fetcher>()(
  '@job-market/boards/Fetcher',
  {
    make: Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      const providerVacancies = yield* ProviderVacancies;
      const queue = yield* Queue;

      const run = Effect.fn('Fetcher.run')(function* (board: Board) {
        const vacancies = yield* fetchBoardVacancies(board).pipe(
          Effect.provideService(HttpClient.HttpClient, client),
        );
        const { inserted, changed, pending } = yield* providerVacancies.upsert(
          board.id,
          vacancies,
        );
        yield* Effect.forEach(
          pending,
          (row) => queue.send(row.id, row.contentHash),
          { concurrency: QUEUE_SEND_CONCURRENCY, discard: true },
        );
        const fetch: BoardFetch = {
          fetched: vacancies.length,
          inserted,
          changed,
          queued: pending.length,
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
