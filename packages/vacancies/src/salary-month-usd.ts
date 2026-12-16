import type { SalaryPeriod } from '@job-market/database/values';

import type { Salary } from './vacancy-fields.ts';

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
