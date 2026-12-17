import { Db } from '@job-market/database';
import { Vacancies } from '@job-market/vacancies';
import { Context, Effect, Layer } from 'effect';
import { FetchHttpClient } from 'effect/http';

import { ProviderVacancies } from '../provider-vacancy/provider-vacancies.ts';
import { run } from './methods/run.ts';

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
      return {
        run: yield* run,
      };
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
