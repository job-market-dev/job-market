import { currencyRates, Db } from '@job-market/database';
import { and, desc, eq, lte } from 'drizzle-orm';
import { Effect } from 'effect';

export const latestUsd = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('CurrencyRates.latestUsd')(function* (
    currency: string,
    onDate: string,
  ) {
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
});
