import { Db } from '@job-market/database';
import { Context, Effect, Layer } from 'effect';

import { CurrencyRateFetcher } from './currency-rate-fetcher.ts';
import { latestUsd } from './methods/latest-usd.ts';
import { refresh } from './methods/refresh.ts';

export class CurrencyRates extends Context.Service<CurrencyRates>()(
  '@job-market/vacancies/CurrencyRates',
  {
    make: Effect.gen(function* () {
      return {
        latestUsd: yield* latestUsd,
        refresh: yield* refresh,
      };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide([Db.layer, CurrencyRateFetcher.layer]),
  );
}
