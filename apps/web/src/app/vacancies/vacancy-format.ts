import type { BoardProvider, SalaryPeriod } from '@job-market/database/values';

type Salary = {
  readonly min: number | null;
  readonly max: number | null;
  readonly currency: string | null;
  readonly period: SalaryPeriod | null;
};

const DAY_MS = 24 * 60 * 60 * 1000;

const PERIODS: Readonly<Record<SalaryPeriod, string>> = {
  hour: 'в час',
  day: 'в день',
  week: 'в неделю',
  month: 'в месяц',
  year: 'в год',
};

const PROVIDERS: Readonly<Record<BoardProvider, string>> = {
  greenhouse: 'Greenhouse',
  ashby: 'Ashby',
};

const DAY_FORMS: Readonly<Record<string, string>> = {
  one: 'день',
  few: 'дня',
  many: 'дней',
  other: 'дня',
};

const VACANCY_FORMS: Readonly<Record<string, string>> = {
  one: 'вакансия',
  few: 'вакансии',
  many: 'вакансий',
  other: 'вакансии',
};

const PLURALS = new Intl.PluralRules('ru');

const COUNT = new Intl.NumberFormat('ru');

const EXACT_DATE = new Intl.DateTimeFormat('ru', {
  dateStyle: 'long',
  timeZone: 'UTC',
});

const ISO_CURRENCY_CODE = /^[A-Za-z]{3}$/u;

export function webUrl(url: string): string | undefined {
  const parsed = URL.parse(url);
  return parsed?.protocol === 'http:' || parsed?.protocol === 'https:'
    ? parsed.href
    : undefined;
}

export function providerName(provider: BoardProvider): string {
  return PROVIDERS[provider];
}

function utcDay(date: Date): number {
  return Math.floor(date.getTime() / DAY_MS);
}

export function relativeDate(publishedAt: Date, now: Date): string {
  const days = utcDay(now) - utcDay(publishedAt);
  if (days <= 0) return 'сегодня';
  if (days === 1) return 'вчера';
  return `${days} ${DAY_FORMS[PLURALS.select(days)]} назад`;
}

export function foundVacancies(total: number): string {
  return `Найдено ${COUNT.format(total)} ${VACANCY_FORMS[PLURALS.select(total)]}`;
}

export function exactDate(publishedAt: Date): string {
  return EXACT_DATE.format(publishedAt);
}

function amountFormat(currency: string | null): {
  readonly format: Intl.NumberFormat;
  readonly unknownCurrency: string | undefined;
} {
  if (currency !== null && ISO_CURRENCY_CODE.test(currency)) {
    return {
      format: new Intl.NumberFormat('ru', {
        style: 'currency',
        currency,
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      }),
      unknownCurrency: undefined,
    };
  }
  return {
    format: new Intl.NumberFormat('ru', { maximumFractionDigits: 2 }),
    unknownCurrency:
      currency === null || currency === '' ? undefined : currency,
  };
}

function amounts(
  format: Intl.NumberFormat,
  min: number | null,
  max: number | null,
): string | undefined {
  if (min !== null && max !== null) {
    return min === max
      ? format.format(min)
      : `${format.format(min)} – ${format.format(max)}`;
  }
  if (min !== null) return `от ${format.format(min)}`;
  if (max !== null) return `до ${format.format(max)}`;
  return undefined;
}

export function formatSalary(salary: Salary): string | undefined {
  const { format, unknownCurrency } = amountFormat(salary.currency);
  const range = amounts(format, salary.min, salary.max);
  if (range === undefined) return undefined;
  return [
    range,
    unknownCurrency,
    salary.period === null ? undefined : PERIODS[salary.period],
  ]
    .filter((part) => part !== undefined)
    .join(' ');
}
