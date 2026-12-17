import { Context, Effect, Layer } from 'effect';
import { FetchHttpClient } from 'effect/http';

import { fetchUsdRates } from './methods/fetch-usd-rates.ts';

export class CurrencyRateFetcher extends Context.Service<CurrencyRateFetcher>()(
  '@job-market/vacancies/CurrencyRateFetcher',
  {
    make: Effect.gen(function* () {
      return { fetchUsdRates: yield* fetchUsdRates };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide(FetchHttpClient.layer),
  );
}
