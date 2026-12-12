import type { Salary } from './vacancy-fields.ts';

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
