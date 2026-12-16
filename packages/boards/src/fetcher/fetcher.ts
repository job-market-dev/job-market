import { Db } from '@job-market/database';
import type { Board } from '@job-market/database';
import { Vacancies } from '@job-market/vacancies';
import { Context, Effect, Layer } from 'effect';
import { FetchHttpClient, HttpClient } from 'effect/http';

import { Queue } from '../parser/queue.ts';
import { ProviderVacancies } from '../provider-vacancy/provider-vacancies.ts';
import type { NewProviderVacancy } from '../provider-vacancy/provider-vacancy.ts';
import { fetchBoardVacancies } from './providers.ts';

const QUEUE_SEND_CONCURRENCY = 10;

export type BoardFetch = {
  readonly fetched: number;
  readonly inserted: number;
  readonly changed: number;
  readonly closed: number;
  readonly queued: number;
};

export class Fetcher extends Context.Service<Fetcher>()(
  '@job-market/boards/Fetcher',
  {
    make: Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      const db = yield* Db;
      const providerVacancies = yield* ProviderVacancies;
      const vacancies = yield* Vacancies;
      const queue = yield* Queue;

      const record = Effect.fn('Fetcher.record')(function* (
        board: Board,
        jobs: readonly (typeof NewProviderVacancy.Type)[],
      ) {
        const upserted = yield* providerVacancies.upsert(board.id, jobs);
        const { closed, vacancyIds } = yield* providerVacancies.closeMissing(
          board.id,
          jobs.map((job) => job.externalId),
        );
        yield* vacancies.close(vacancyIds, 'gone');
        yield* vacancies.reopen(upserted.reopenedVacancyIds);
        return { ...upserted, closed };
      });

      const run = Effect.fn('Fetcher.run')(function* (board: Board) {
        const jobs = yield* fetchBoardVacancies(board).pipe(
          Effect.provideService(HttpClient.HttpClient, client),
        );
        const { inserted, changed, closed, pending } = yield* db.transaction(
          () => record(board, jobs),
        );
        yield* Effect.forEach(
          pending,
          (row) => queue.send(row.id, row.contentHash),
          { concurrency: QUEUE_SEND_CONCURRENCY, discard: true },
        );
        const fetch: BoardFetch = {
          fetched: jobs.length,
          inserted,
          changed,
          closed,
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
    Layer.provide([
      FetchHttpClient.layer,
      Db.layer,
      ProviderVacancies.layer,
      Vacancies.layer,
    ]),
  );
}
