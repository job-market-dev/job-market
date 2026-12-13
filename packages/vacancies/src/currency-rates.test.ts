import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { currencyRates, Db } from '@job-market/database';
import { inArray } from 'drizzle-orm';
import { Effect } from 'effect';

import { latestUsdRate } from './currency-rates.ts';

function runOnTestDb<A, E>(effect: Effect.Effect<A, E, Db>): Promise<A> {
  return Effect.runPromise(effect.pipe(Effect.provide(Db.layer)));
}

const TEST_CURRENCIES = ['XQA', 'XQB'];

const deleteTestRates = Effect.gen(function* () {
  const db = yield* Db;
  yield* db
    .delete(currencyRates)
    .where(inArray(currencyRates.currency, TEST_CURRENCIES));
});

before(() =>
  runOnTestDb(
    Effect.gen(function* () {
      yield* deleteTestRates;
      const db = yield* Db;
      yield* db.insert(currencyRates).values([
        { date: '2026-01-01', currency: 'XQA', usdRate: 0.5 },
        { date: '2026-01-05', currency: 'XQA', usdRate: 0.6 },
        { date: '2026-01-10', currency: 'XQA', usdRate: 0.7 },
        { date: '2026-01-07', currency: 'XQB', usdRate: 9 },
      ]);
    }),
  ),
);

after(() => runOnTestDb(deleteTestRates));

describe('latestUsdRate', () => {
  const cases: readonly [string, string, string, number | undefined][] = [
    ['the rate of that day', 'XQA', '2026-01-05', 0.6],
    ['the latest earlier rate', 'XQA', '2026-01-07', 0.6],
    ['the latest rate after the last load', 'XQA', '2026-02-01', 0.7],
    ['nothing before the first load', 'XQA', '2025-12-31', undefined],
    ['nothing for a currency without rates', 'XQC', '2026-01-07', undefined],
  ];

  for (const [name, currency, onDate, expected] of cases) {
    test(`takes ${name}`, async () => {
      assert.equal(
        await runOnTestDb(latestUsdRate(currency, onDate)),
        expected,
      );
    });
  }
});
