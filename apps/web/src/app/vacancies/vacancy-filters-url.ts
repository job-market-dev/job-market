import {
  CONTRACT_TYPES,
  WORKPLACES,
  WORK_HOURS,
} from '@job-market/database/values';
import { Vacancies } from '@job-market/vacancies/client';
import { Schema } from 'effect';
import {
  createLoader,
  createParser,
  createSerializer,
  parseAsArrayOf,
  parseAsInteger,
  parseAsStringLiteral,
} from 'nuqs/server';
import type { LoaderInput, Nullable, inferParserType } from 'nuqs/server';

import {
  ANYWHERE_LABELS,
  CONTRACT_TYPE_LABELS,
  EXTRA_LABELS,
  GRADE_LABELS,
  POSTED_LABELS,
  SEARCH_SCOPE_LABELS,
  SEARCH_SORT_LABELS,
  WORKPLACE_LABELS,
  WORK_HOURS_LABELS,
} from './vacancy-labels.ts';

export type FilterParam = keyof Vacancies.VacancyFilters;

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
  readonly options: readonly FilterOption<
    Vacancies.VacancyFilters[Param][number]
  >[];
};

export type CountedOption = FilterOption<string> & {
  readonly count: number | undefined;
  readonly disabled: boolean;
};

export type FilterPill = {
  readonly key: string;
  readonly label: string;
  readonly param: FilterParam;
  readonly rest: readonly string[];
};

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
    options: optionsOf(Vacancies.GRADES, GRADE_LABELS),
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
    options: optionsOf(Vacancies.ANYWHERE_FLAGS, ANYWHERE_LABELS),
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
    options: optionsOf(Vacancies.POSTED_PERIODS, POSTED_LABELS),
  },
  extra: {
    param: 'extra',
    title: 'Дополнительно',
    choice: MANY,
    options: optionsOf(Vacancies.EXTRA_FLAGS, EXTRA_LABELS),
  },
};

export const VACANCY_FILTERS = Object.values(FILTERS);

export function vacancyFiltersOf(
  companies: readonly Vacancies.CompanyOption[],
): typeof VACANCY_FILTERS {
  return VACANCY_FILTERS.map((entry) =>
    entry.param === 'company'
      ? {
          param: entry.param,
          title: entry.title,
          choice: entry.choice,
          options: companies.map(({ id, name }) => ({
            value: id,
            label: name,
          })),
        }
      : entry,
  );
}

const companyId = createParser({
  parse: (value) => (isCompanyId(value) ? value : null),
  serialize: String,
});

function many<Value extends string>(values: readonly Value[]) {
  return parseAsArrayOf(parseAsStringLiteral(values)).withDefault([]);
}

const postedPeriods = parseAsArrayOf(
  parseAsStringLiteral(Vacancies.POSTED_PERIODS),
);

const onePostedPeriod = createParser({
  parse: (value) => {
    const periods = postedPeriods.parse(value) ?? [];
    const period = Vacancies.POSTED_PERIODS.find((known) =>
      periods.includes(known),
    );
    return period === undefined ? null : [period];
  },
  serialize: postedPeriods.serialize,
  eq: postedPeriods.eq,
}).withDefault([]);

const filterParsers = {
  grade: many(Vacancies.GRADES),
  workplace: many(WORKPLACES),
  anywhere: many(Vacancies.ANYWHERE_FLAGS),
  hours: many(WORK_HOURS),
  contract: many(CONTRACT_TYPES),
  company: parseAsArrayOf(companyId).withDefault([]),
  posted: onePostedPeriod,
  extra: many(Vacancies.EXTRA_FLAGS),
} satisfies Record<FilterParam, unknown>;

const searchText = createParser({
  parse: (value) => value.trim(),
  serialize: (value) => value.trim(),
  eq: (left, right) => left.trim() === right.trim(),
}).withDefault('');

export const FILTERS_RESET: { readonly [Param in FilterParam]: null } = {
  grade: null,
  workplace: null,
  anywhere: null,
  hours: null,
  contract: null,
  company: null,
  posted: null,
  extra: null,
};

export const searchParsers = {
  ...filterParsers,
  q: searchText,
  in: parseAsStringLiteral(Vacancies.SEARCH_SCOPES).withDefault('all'),
  sort: parseAsStringLiteral(Vacancies.SEARCH_SORTS),
  page: parseAsInteger.withDefault(1),
};

type SearchParams = inferParserType<typeof searchParsers>;

export type VacancySearchParams = Omit<SearchParams, 'sort'> & {
  readonly sort: Vacancies.SearchSort;
};

const loadSearchParams = createLoader(searchParsers);

const serializeSearchParams = createSerializer(searchParsers);

function withSort(params: SearchParams): VacancySearchParams {
  const relevance = params.q !== '' && params.sort !== 'new';
  return { ...params, sort: relevance ? 'relevance' : 'new' };
}

async function loadLater(
  input: Promise<LoaderInput>,
): Promise<VacancySearchParams> {
  return withSort(await loadSearchParams(input));
}

export function loadVacancySearch(input: LoaderInput): VacancySearchParams;
export function loadVacancySearch(
  input: Promise<LoaderInput>,
): Promise<VacancySearchParams>;
export function loadVacancySearch(
  input: LoaderInput | Promise<LoaderInput>,
): VacancySearchParams | Promise<VacancySearchParams> {
  if (input instanceof Promise) return loadLater(input);
  return withSort(loadSearchParams(input));
}

export function serializeSearch(
  values: Partial<Nullable<SearchParams>>,
): string {
  const searched = (values.q?.trim() ?? '') !== '';
  return serializeSearchParams({
    ...values,
    sort: searched && values.sort === 'new' ? 'new' : null,
  });
}

export const SEARCH_SCOPE_OPTIONS = optionsOf(
  Vacancies.SEARCH_SCOPES,
  SEARCH_SCOPE_LABELS,
);

export function searchSortOptionsOf(
  q: string,
): readonly FilterOption<Vacancies.SearchSort>[] {
  const sorts = optionsOf(Vacancies.SEARCH_SORTS, SEARCH_SORT_LABELS);
  return q === '' ? sorts.filter(({ value }) => value !== 'relevance') : sorts;
}

export function filterPillsOf(
  filters: Vacancies.VacancyFilters,
  companies: readonly Vacancies.CompanyOption[] = [],
): readonly FilterPill[] {
  return vacancyFiltersOf(companies).flatMap(({ param, options }) => {
    const selected: readonly string[] = filters[param];
    return options
      .filter(({ value }) => selected.includes(value))
      .map(({ value, label }) => ({
        key: `${param}:${value}`,
        label,
        param,
        rest: selected.filter((other) => other !== value),
      }));
  });
}

export function countedOptionsOf(
  options: readonly FilterOption<string>[],
  selected: readonly string[],
  counts?: Vacancies.VacancyFacets['grade'],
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
