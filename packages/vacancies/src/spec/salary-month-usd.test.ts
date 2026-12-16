import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { SalaryPeriod } from '@job-market/database/values';

import { salaryMonthUsd } from '../salary-month-usd.ts';

function salary(
  period: SalaryPeriod | null,
  min: number | null,
  max: number | null,
  currency = 'EUR',
) {
  return { min, max, currency, period, raw: null, gross: null };
}

describe('salaryMonthUsd', () => {
  const periods: readonly [SalaryPeriod, number, number, number][] = [
    ['hour', 10, 20, 173],
    ['day', 100, 200, 21],
    ['week', 1000, 2000, 4.33],
    ['month', 5000, 10000, 1],
  ];

  for (const [period, min, max, months] of periods) {
    test(`multiplies a ${period} salary by ${months} and the rate`, () => {
      assert.deepEqual(salaryMonthUsd(salary(period, min, max), 2), {
        min: min * months * 2,
        max: max * months * 2,
      });
    });
  }

  test('a year salary is divided by 12', () => {
    assert.deepEqual(salaryMonthUsd(salary('year', 120000, null), 1), {
      min: 10000,
      max: null,
    });
  });

  test('a missing bound stays null on its own', () => {
    assert.deepEqual(salaryMonthUsd(salary('month', null, 3000), 0.5), {
      min: null,
      max: 1500,
    });
  });

  test('without a rate both bounds are null', () => {
    assert.deepEqual(salaryMonthUsd(salary('month', 1000, 2000)), {
      min: null,
      max: null,
    });
  });

  test('USD takes rate 1 without a stored rate', () => {
    assert.deepEqual(salaryMonthUsd(salary('hour', 50, null, 'USD')), {
      min: 50 * 173,
      max: null,
    });
  });

  test('without a period or a salary both bounds are null', () => {
    assert.deepEqual(salaryMonthUsd(salary(null, 1000, 2000), 1), {
      min: null,
      max: null,
    });
    assert.deepEqual(salaryMonthUsd(null, 1), { min: null, max: null });
  });
});
