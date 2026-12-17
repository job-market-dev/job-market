import type { SalaryPeriod } from '@job-market/database/values';
import type { Vacancies } from '@job-market/vacancies';

import {
  CONTRACT_TYPE_LABELS,
  PERKS,
  SENIORITY_LABELS,
  WORKPLACE_LABELS,
  WORK_HOURS_LABELS,
} from './vacancy-labels.ts';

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

type CardFacts = {
  readonly place: string | undefined;
  readonly grades: readonly string[];
  readonly employment: readonly string[];
  readonly perks: readonly string[];
  readonly agency: boolean;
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

export function cardFactsOf(vacancy: Vacancies.ListedVacancy): CardFacts {
  const workplace =
    vacancy.workplace === null
      ? undefined
      : WORKPLACE_LABELS[vacancy.workplace];
  const places =
    vacancy.locations.length === 0 ? undefined : vacancy.locations.join(', ');
  const place = [workplace, places].filter((part) => part !== undefined);
  return {
    place: place.length === 0 ? undefined : place.join(' · '),
    grades: vacancy.seniorities.map((seniority) => SENIORITY_LABELS[seniority]),
    employment: [
      ...vacancy.workHours.map((hours) => WORK_HOURS_LABELS[hours]),
      ...vacancy.contractTypes.map((type) => CONTRACT_TYPE_LABELS[type]),
    ],
    perks: PERKS.filter(({ field }) => vacancy[field] === true).map(
      ({ label }) => label,
    ),
    agency: vacancy.hiringParty === 'agency',
  };
}

function utcDay(date: Date): number {
  return Math.floor(date.getTime() / DAY_MS);
}

export function relativeDate(postedAt: Date, now: Date): string {
  const days = utcDay(now) - utcDay(postedAt);
  if (days <= 0) return 'сегодня';
  if (days === 1) return 'вчера';
  return `${days} ${DAY_FORMS[PLURALS.select(days)]} назад`;
}

export function foundVacancies(total: number): string {
  return `Найдено ${COUNT.format(total)} ${VACANCY_FORMS[PLURALS.select(total)]}`;
}

export function exactDate(postedAt: Date): string {
  return EXACT_DATE.format(postedAt);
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
