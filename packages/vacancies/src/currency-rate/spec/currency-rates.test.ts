import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { currencyRates, Db } from '@job-market/database';
import { eq } from 'drizzle-orm';
import { Effect, Layer } from 'effect';

import {
  currencyRatesWithoutApi,
  fetcherReturning,
} from '../../spec/currency-rates.test-utils.ts';
import { runInRolledBackTransaction } from '../../spec/db.test-utils.ts';
import { CurrencyRates } from '../currency-rates.ts';

const insertTestRates = Effect.fn('insertTestRates')(function* () {
  const db = yield* Db;
  yield* db.insert(currencyRates).values([
    { date: '2026-01-01', currency: 'XQA', usdRate: 0.5 },
    { date: '2026-01-05', currency: 'XQA', usdRate: 0.6 },
    { date: '2026-01-10', currency: 'XQA', usdRate: 0.7 },
    { date: '2026-01-07', currency: 'XQB', usdRate: 9 },
  ]);
});

describe('CurrencyRates.latestUsd', () => {
  const cases: readonly [string, string, string, number | undefined][] = [
    ['the rate of that day', 'XQA', '2026-01-05', 0.6],
    ['the latest earlier rate', 'XQA', '2026-01-07', 0.6],
    ['the latest rate after the last load', 'XQA', '2026-02-01', 0.7],
    ['nothing before the first load', 'XQA', '2025-12-31', undefined],
    ['nothing for a currency without rates', 'XQC', '2026-01-07', undefined],
  ];

  for (const [name, currency, onDate, expected] of cases) {
    test(`takes ${name}`, async () => {
      await runInRolledBackTransaction(
        Effect.gen(function* () {
          yield* insertTestRates();
          const rates = yield* CurrencyRates;
          assert.equal(yield* rates.latestUsd(currency, onDate), expected);
        }).pipe(Effect.provide(currencyRatesWithoutApi)),
      );
    });
  }
});

function refreshWith(usdRate: number) {
  const fetcher = fetcherReturning({
    date: '2026-03-01',
    rates: [{ currency: 'XQA', usdRate }],
  });
  return CurrencyRates.use((rates) => rates.refresh()).pipe(
    Effect.provide(
      CurrencyRates.layerWithoutDependencies.pipe(Layer.provide(fetcher)),
    ),
  );
}

describe('CurrencyRates.refresh', () => {
  test('writes fetched rates and overwrites the same day', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        assert.deepEqual(yield* refreshWith(0.5), {
          date: '2026-03-01',
          currencies: 1,
        });
        yield* refreshWith(0.8);
        const db = yield* Db;
        const rows = yield* db
          .select({ usdRate: currencyRates.usdRate })
          .from(currencyRates)
          .where(eq(currencyRates.currency, 'XQA'));
        assert.deepEqual(rows, [{ usdRate: 0.8 }]);
      }),
    );
  });
});
