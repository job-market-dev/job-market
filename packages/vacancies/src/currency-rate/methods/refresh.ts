import { currencyRates, Db } from '@job-market/database';
import { sql } from 'drizzle-orm';
import { Effect } from 'effect';

import { CurrencyRateFetcher } from '../currency-rate-fetcher.ts';

export const refresh = Effect.gen(function* () {
  const db = yield* Db;
  const fetcher = yield* CurrencyRateFetcher;
  return Effect.fn('CurrencyRates.refresh')(function* () {
    const { date, rates } = yield* fetcher.fetchUsdRates();
    if (rates.length === 0) return { date, currencies: 0 };
    yield* db
      .insert(currencyRates)
      .values(rates.map((rate) => ({ ...rate, date })))
      .onConflictDoUpdate({
        target: [currencyRates.date, currencyRates.currency],
        set: { usdRate: sql`excluded.usd_rate` },
      });
    return { date, currencies: rates.length };
  });
});
