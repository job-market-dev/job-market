import { currencyRates, Db } from '@job-market/database';
import { and, desc, eq, lte, sql } from 'drizzle-orm';
import { Effect } from 'effect';

import { CurrencyRateFetcher } from './currency-rate-fetcher.ts';

export const latestUsdRate = Effect.fn('latestUsdRate')(function* (
  currency: string,
  onDate: string,
) {
  const db = yield* Db;
  const [row] = yield* db
    .select({ usdRate: currencyRates.usdRate })
    .from(currencyRates)
    .where(
      and(
        eq(currencyRates.currency, currency),
        lte(currencyRates.date, onDate),
      ),
    )
    .orderBy(desc(currencyRates.date))
    .limit(1);
  return row?.usdRate;
});

export const refreshCurrencyRates = Effect.fn('refreshCurrencyRates')(
  function* () {
    const fetcher = yield* CurrencyRateFetcher;
    const { date, rates } = yield* fetcher.fetchUsdRates();
    if (rates.length === 0) return { date, currencies: 0 };
    const db = yield* Db;
    yield* db
      .insert(currencyRates)
      .values(rates.map((rate) => ({ ...rate, date })))
      .onConflictDoUpdate({
        target: [currencyRates.date, currencyRates.currency],
        set: { usdRate: sql`excluded.usd_rate` },
      });
    return { date, currencies: rates.length };
  },
);
