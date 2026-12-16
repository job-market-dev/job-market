import {
  CONTRACT_TYPES,
  SENIORITIES,
  WORKPLACES,
  WORK_HOURS,
} from '@job-market/database/values';
import type {
  AnywhereFlag,
  CompanyOption,
  ExtraFlag,
  FilterCounts,
  Grade,
  PostedPeriod,
  VacancyFilters,
} from '@job-market/vacancies';
import { Schema } from 'effect';

import {
  ANYWHERE_LABELS,
  CONTRACT_TYPE_LABELS,
  EXTRA_LABELS,
  GRADE_LABELS,
  POSTED_LABELS,
  WORKPLACE_LABELS,
  WORK_HOURS_LABELS,
} from './vacancy-labels.ts';

type FilterParam = keyof VacancyFilters;

type FilterOption<Value extends string> = {
  readonly value: Value;
  readonly label: string;
};

type FilterChoice =
  | { readonly kind: 'one'; readonly anyLabel: string }
  | { readonly kind: 'many' };

type FilterEntry<Param extends FilterParam> = {
  readonly param: Param;
  readonly title: string | undefined;
  readonly choice: FilterChoice;
  readonly options: readonly FilterOption<VacancyFilters[Param][number]>[];
};

type SearchValue = string | readonly string[] | undefined;

export type SearchParams = Readonly<Record<string, SearchValue>>;

export type CountedOption = FilterOption<string> & {
  readonly count: number | undefined;
  readonly disabled: boolean;
};

export type FilterPill = {
  readonly key: string;
  readonly label: string;
  readonly query: string;
};

const POSTED_PERIODS = [
  '1d',
  '3d',
  '7d',
  '30d',
] as const satisfies readonly PostedPeriod[];

const GRADES = [...SENIORITIES, 'unknown'] as const satisfies readonly Grade[];

const ANYWHERE_FLAGS = ['1'] as const satisfies readonly AnywhereFlag[];

const EXTRA_FLAGS = [
  'relocation',
  'visa',
  'equity',
  'no_agency',
] as const satisfies readonly ExtraFlag[];

const isCompanyId = Schema.is(Schema.String.check(Schema.isGUID()));

const MANY: FilterChoice = { kind: 'many' };

function optionsOf<Value extends string>(
  values: readonly Value[],
  labels: Readonly<Record<Value, string>>,
): readonly FilterOption<Value>[] {
  return values.map((value) => ({ value, label: labels[value] }));
}

const FILTERS: { readonly [Param in FilterParam]: FilterEntry<Param> } = {
  grade: {
    param: 'grade',
    title: 'Грейд',
    choice: MANY,
    options: optionsOf(GRADES, GRADE_LABELS),
  },
  workplace: {
    param: 'workplace',
    title: 'Формат работы',
    choice: MANY,
    options: optionsOf(WORKPLACES, WORKPLACE_LABELS),
  },
  anywhere: {
    param: 'anywhere',
    title: undefined,
    choice: MANY,
    options: optionsOf(ANYWHERE_FLAGS, ANYWHERE_LABELS),
  },
  hours: {
    param: 'hours',
    title: 'Занятость',
    choice: MANY,
    options: optionsOf(WORK_HOURS, WORK_HOURS_LABELS),
  },
  contract: {
    param: 'contract',
    title: 'Форма найма',
    choice: MANY,
    options: optionsOf(CONTRACT_TYPES, CONTRACT_TYPE_LABELS),
  },
  company: {
    param: 'company',
    title: 'Компания',
    choice: MANY,
    options: [],
  },
  posted: {
    param: 'posted',
    title: 'Опубликована',
    choice: { kind: 'one', anyLabel: 'За всё время' },
    options: optionsOf(POSTED_PERIODS, POSTED_LABELS),
  },
  extra: {
    param: 'extra',
    title: 'Дополнительно',
    choice: MANY,
    options: optionsOf(EXTRA_FLAGS, EXTRA_LABELS),
  },
};

export const VACANCY_FILTERS = Object.values(FILTERS);

export function vacancyFiltersOf(
  companies: readonly CompanyOption[],
): typeof VACANCY_FILTERS {
  return VACANCY_FILTERS.map((entry) =>
    entry.param === 'company'
      ? {
          ...entry,
          options: companies.map(({ id, name }) => ({
            value: id,
            label: name,
          })),
        }
      : entry,
  );
}

function searchWords(search: SearchParams, param: string): ReadonlySet<string> {
  const raw = search[param];
  return new Set(
    (typeof raw === 'string' ? [raw] : (raw ?? [])).flatMap((value) =>
      value.split(','),
    ),
  );
}

function selectedValues<Value extends string>(
  {
    param,
    choice,
    options,
  }: {
    readonly param: string;
    readonly choice: FilterChoice;
    readonly options: readonly FilterOption<Value>[];
  },
  search: SearchParams,
): readonly Value[] {
  const words = searchWords(search, param);
  const selected = options.flatMap(({ value }) =>
    words.has(value) ? [value] : [],
  );
  return choice.kind === 'one' ? selected.slice(0, 1) : selected;
}

export function parseFilters(search: SearchParams): VacancyFilters {
  return {
    grade: selectedValues(FILTERS.grade, search),
    workplace: selectedValues(FILTERS.workplace, search),
    anywhere: selectedValues(FILTERS.anywhere, search),
    hours: selectedValues(FILTERS.hours, search),
    contract: selectedValues(FILTERS.contract, search),
    company: [...searchWords(search, 'company')].filter((word) =>
      isCompanyId(word),
    ),
    posted: selectedValues(FILTERS.posted, search),
    extra: selectedValues(FILTERS.extra, search),
  };
}

export function serializeFilters(filters: VacancyFilters): string {
  return VACANCY_FILTERS.flatMap(({ param }) => {
    const values = filters[param];
    return values.length === 0
      ? []
      : [
          `${param}=${values.map((value) => encodeURIComponent(value)).join(',')}`,
        ];
  }).join('&');
}

export function withFilter(
  filters: VacancyFilters,
  param: FilterParam,
  values: readonly string[],
): VacancyFilters {
  return parseFilters({ ...filters, [param]: values });
}

export function filterPillsOf(
  filters: VacancyFilters,
  companies: readonly CompanyOption[] = [],
): readonly FilterPill[] {
  return vacancyFiltersOf(companies).flatMap(({ param, options }) => {
    const selected: readonly string[] = filters[param];
    return options
      .filter(({ value }) => selected.includes(value))
      .map(({ value, label }) => ({
        key: `${param}:${value}`,
        label,
        query: serializeFilters(
          withFilter(
            filters,
            param,
            selected.filter((other) => other !== value),
          ),
        ),
      }));
  });
}

export function countedOptionsOf(
  options: readonly FilterOption<string>[],
  selected: readonly string[],
  counts?: FilterCounts,
): readonly CountedOption[] {
  return options.map(({ value, label }) => {
    const count = counts === undefined ? undefined : (counts[value] ?? 0);
    return {
      value,
      label,
      count,
      disabled: count === 0 && !selected.includes(value),
    };
  });
}
