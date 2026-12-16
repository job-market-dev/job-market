import type {
  FilterCounts,
  PostedPeriod,
  VacancyFilters,
} from '@job-market/vacancies';

import { POSTED_LABELS } from './vacancy-labels.ts';

type FilterParam = keyof VacancyFilters;

type FilterOption<Value extends string> = {
  readonly value: Value;
  readonly label: string;
};

type FilterEntry<Param extends FilterParam> = {
  readonly param: Param;
  readonly title: string;
  readonly anyLabel: string;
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

function optionsOf<Value extends string>(
  values: readonly Value[],
  labels: Readonly<Record<Value, string>>,
): readonly FilterOption<Value>[] {
  return values.map((value) => ({ value, label: labels[value] }));
}

const FILTERS: { readonly [Param in FilterParam]: FilterEntry<Param> } = {
  posted: {
    param: 'posted',
    title: 'Опубликована',
    anyLabel: 'За всё время',
    options: optionsOf(POSTED_PERIODS, POSTED_LABELS),
  },
};

export const VACANCY_FILTERS = Object.values(FILTERS);

function selectedValues<Value extends string>(
  {
    param,
    options,
  }: {
    readonly param: string;
    readonly options: readonly FilterOption<Value>[];
  },
  search: SearchParams,
): readonly Value[] {
  const raw = search[param];
  const words = new Set(
    (typeof raw === 'string' ? [raw] : (raw ?? [])).flatMap((value) =>
      value.split(','),
    ),
  );
  return options
    .flatMap(({ value }) => (words.has(value) ? [value] : []))
    .slice(0, 1);
}

export function parseFilters(search: SearchParams): VacancyFilters {
  return { posted: selectedValues(FILTERS.posted, search) };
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

export function filterPillsOf(filters: VacancyFilters): readonly FilterPill[] {
  return VACANCY_FILTERS.flatMap(({ param, options }) => {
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
