import type { SalaryPeriod } from '@job-market/database/values';

import type { Salary } from './vacancy.ts';

type SalaryFields = typeof Salary.Type;

const CURRENCY_CODE = /^[A-Z]{3}$/u;

function positiveBound(bound: number | null): number | null {
  return bound !== null && Number.isFinite(bound) && bound > 0 ? bound : null;
}

function blankToNull(text: string | null): string | null {
  const trimmed = text?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
}

export function normalizeSalary(
  salary: SalaryFields,
): SalaryFields | undefined {
  const min = positiveBound(salary.min);
  const max = positiveBound(salary.max);
  if (min === null && max === null) return undefined;
  if (min !== null && max !== null && min > max) return undefined;
  const currency = salary.currency?.trim().toUpperCase() ?? '';
  if (!CURRENCY_CODE.test(currency)) return undefined;
  return {
    min,
    max,
    currency,
    period: salary.period,
    raw: blankToNull(salary.raw),
    gross: salary.gross,
  };
}

const MONTHS_PER_PERIOD: Readonly<Record<SalaryPeriod, number>> = {
  hour: 173,
  day: 21,
  week: 4.33,
  month: 1,
  year: 1 / 12,
};

export type SalaryMonthUsd = {
  readonly min: number | null;
  readonly max: number | null;
};

const NO_SALARY_MONTH_USD: SalaryMonthUsd = { min: null, max: null };

export function salaryMonthUsd(
  salary: typeof Salary.Type | null,
  storedUsdRate?: number,
): SalaryMonthUsd {
  if (salary === null) return NO_SALARY_MONTH_USD;
  if (salary.period === null) return NO_SALARY_MONTH_USD;
  const usdRate = salary.currency === 'USD' ? 1 : storedUsdRate;
  if (usdRate === undefined) return NO_SALARY_MONTH_USD;
  const factor = MONTHS_PER_PERIOD[salary.period] * usdRate;
  return {
    min: salary.min === null ? null : salary.min * factor,
    max: salary.max === null ? null : salary.max * factor,
  };
}
