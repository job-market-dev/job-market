import { Effect, Layer } from 'effect';

import { CurrencyRateFetcher } from '../currency-rate/currency-rate-fetcher.ts';
import { CurrencyRates } from '../currency-rate/currency-rates.ts';

type UsdRates = Effect.Success<
  ReturnType<Parameters<typeof CurrencyRateFetcher.of>[0]['fetchUsdRates']>
>;

export function fetcherReturning(rates: UsdRates) {
  return Layer.succeed(
    CurrencyRateFetcher,
    CurrencyRateFetcher.of({ fetchUsdRates: () => Effect.succeed(rates) }),
  );
}

export const currencyRatesWithoutApi =
  CurrencyRates.layerWithoutDependencies.pipe(
    Layer.provide(fetcherReturning({ date: '1970-01-01', rates: [] })),
  );
