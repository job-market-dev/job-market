import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { normalizeSalary } from '../normalize-salary.ts';

const salary = {
  min: 120_000,
  max: 150_000,
  currency: 'USD',
  period: 'year',
  raw: '$120,000 – $150,000',
  gross: true,
} as const;

describe('normalizeSalary', () => {
  test('keeps a sensible range and tidies the currency and the raw text', () => {
    assert.deepEqual(
      normalizeSalary({ ...salary, currency: ' usd ', raw: '  ' }),
      { ...salary, raw: null },
    );
  });

  test('keeps a range with one bound and drops a bound that is not positive', () => {
    assert.deepEqual(normalizeSalary({ ...salary, min: 0 }), {
      ...salary,
      min: null,
    });
    assert.deepEqual(normalizeSalary({ ...salary, max: null }), {
      ...salary,
      max: null,
    });
  });

  for (const [name, nonsense] of [
    ['no bounds', { ...salary, min: null, max: null }],
    ['negative bounds', { ...salary, min: -1, max: -5 }],
    ['min above max', { ...salary, min: 150_000, max: 120_000 }],
    ['no currency', { ...salary, currency: null }],
    ['a currency that is not ISO 4217', { ...salary, currency: '$' }],
  ] as const) {
    test(`a salary with ${name} is dropped`, () => {
      assert.equal(normalizeSalary(nonsense), undefined);
    });
  }
});
