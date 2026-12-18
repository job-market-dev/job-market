'use client';

import type { Vacancies } from '@job-market/vacancies/client';
import {
  Button,
  Checkbox,
  Code,
  Group,
  Pill,
  Radio,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { useQueryStates } from 'nuqs';
import { useCallback, useMemo, useState, useTransition } from 'react';
import type { ChangeEvent, ReactNode, SubmitEvent } from 'react';

import {
  SEARCH_SCOPE_OPTIONS,
  FILTERS_RESET,
  searchSortOptionsOf,
  countedOptionsOf,
  filterPillsOf,
  searchParsers,
  vacancyFiltersOf,
} from './vacancy-filters-url.ts';
import type {
  CountedOption,
  FilterParam,
  FilterPill,
} from './vacancy-filters-url.ts';

type FiltersProps = Readonly<{ filters: Vacancies.VacancyFilters }>;

type FilterEntry = ReturnType<typeof vacancyFiltersOf>[number];

type FacetsProps = Readonly<{ facets: Vacancies.VacancyFacets | undefined }>;

function useSetSearch(): ReturnType<
  typeof useQueryStates<typeof searchParsers>
>[1] {
  const [, startTransition] = useTransition();
  const [, setSearch] = useQueryStates(searchParsers, {
    shallow: false,
    history: 'push',
    startTransition,
  });
  return setSearch;
}

function useSetFilter(): (
  param: FilterParam | null,
  values?: readonly string[],
) => void {
  const setSearch = useSetSearch();
  return useCallback(
    (param, values = []) => {
      void setSearch(
        param === null
          ? { ...FILTERS_RESET, page: null }
          : { [param]: [...values], page: null },
      );
    },
    [setSearch],
  );
}

function useCountLabel({ label, count }: CountedOption): ReactNode {
  return useMemo(
    () =>
      count === undefined ? (
        label
      ) : (
        <Group gap="xs" wrap="nowrap">
          <Text size="sm">{label}</Text>
          <Text size="xs" c="dimmed">
            {count.toLocaleString('ru')}
          </Text>
        </Group>
      ),
    [label, count],
  );
}

function CountedRadio({
  option,
}: Readonly<{ option: CountedOption }>): ReactNode {
  const label = useCountLabel(option);
  return (
    <Radio value={option.value} disabled={option.disabled} label={label} />
  );
}

function CountedCheckbox({
  option,
}: Readonly<{ option: CountedOption }>): ReactNode {
  const label = useCountLabel(option);
  return (
    <Checkbox value={option.value} disabled={option.disabled} label={label} />
  );
}

type FilterProps = FiltersProps &
  FacetsProps &
  Readonly<{ entry: FilterEntry; anyLabel: string }>;

function FilterRadios({
  filters,
  facets,
  entry,
  anyLabel,
}: FilterProps): ReactNode {
  const setFilter = useSetFilter();
  const { param, title, options } = entry;
  const select = useCallback(
    (value: string) => {
      setFilter(param, value === '' ? [] : [value]);
    },
    [setFilter, param],
  );
  return (
    <Radio.Group
      label={title}
      value={filters[param][0] ?? ''}
      onChange={select}
    >
      <Stack gap="xs" mt="xs">
        <Radio value="" label={anyLabel} />
        {countedOptionsOf(options, filters[param], facets?.[param]).map(
          (option) => (
            <CountedRadio key={option.value} option={option} />
          ),
        )}
      </Stack>
    </Radio.Group>
  );
}

function FilterCheckboxes({
  filters,
  facets,
  entry,
}: FiltersProps & FacetsProps & Readonly<{ entry: FilterEntry }>): ReactNode {
  const setFilter = useSetFilter();
  const { param, title, options } = entry;
  const select = useCallback(
    (values: string[]) => {
      setFilter(param, values);
    },
    [setFilter, param],
  );
  const selected = useMemo(() => [...filters[param]], [filters, param]);
  return (
    <Checkbox.Group label={title} value={selected} onChange={select}>
      <Stack gap="xs" mt="xs">
        {countedOptionsOf(options, filters[param], facets?.[param]).map(
          (option) => (
            <CountedCheckbox key={option.value} option={option} />
          ),
        )}
      </Stack>
    </Checkbox.Group>
  );
}

export function FilterColumn({
  filters,
  facets,
}: FiltersProps & FacetsProps): ReactNode {
  return (
    <Stack gap="lg">
      {vacancyFiltersOf(facets?.companies ?? []).map((entry) =>
        entry.options.length === 0 ? null : entry.choice.kind === 'one' ? (
          <FilterRadios
            key={entry.param}
            filters={filters}
            facets={facets}
            entry={entry}
            anyLabel={entry.choice.anyLabel}
          />
        ) : (
          <FilterCheckboxes
            key={entry.param}
            filters={filters}
            facets={facets}
            entry={entry}
          />
        ),
      )}
    </Stack>
  );
}

function RemovablePill({ pill }: Readonly<{ pill: FilterPill }>): ReactNode {
  const setFilter = useSetFilter();
  const remove = useCallback(() => {
    setFilter(pill.param, pill.rest);
  }, [setFilter, pill.param, pill.rest]);
  return (
    <Pill size="md" withRemoveButton onRemove={remove}>
      {pill.label}
    </Pill>
  );
}

export function FilterPills({
  filters,
  companies,
}: FiltersProps &
  Readonly<{ companies: readonly Vacancies.CompanyOption[] }>): ReactNode {
  const setFilter = useSetFilter();
  const reset = useCallback(() => {
    setFilter(null);
  }, [setFilter]);
  const pills = filterPillsOf(filters, companies);
  if (pills.length === 0) return null;
  return (
    <Group gap="xs">
      {pills.map((pill) => (
        <RemovablePill key={pill.key} pill={pill} />
      ))}
      <Button variant="subtle" size="compact-sm" onClick={reset}>
        Сбросить всё
      </Button>
    </Group>
  );
}

type VacancySearchProps = Readonly<{
  q: string;
  scope: Vacancies.SearchScope;
  sort: Vacancies.SearchSort;
}>;

export function VacancySearch({
  q,
  scope,
  sort,
}: VacancySearchProps): ReactNode {
  const [text, setText] = useState(q);
  const setSearch = useSetSearch();
  const change = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    setText(event.currentTarget.value);
  }, []);
  const submit = useCallback(
    (event: SubmitEvent<HTMLFormElement>) => {
      event.preventDefault();
      void setSearch({
        q: text,
        page: null,
        ...(text.trim() === '' ? { sort: null } : {}),
      });
    },
    [setSearch, text],
  );
  const selectScope = useCallback(
    (value: string) => {
      void setSearch({ in: value === 'title' ? 'title' : null, page: null });
    },
    [setSearch],
  );
  const selectSort = useCallback(
    (value: string | null) => {
      void setSearch({
        sort: q !== '' && value === 'new' ? 'new' : null,
        page: null,
      });
    },
    [setSearch, q],
  );
  return (
    <form onSubmit={submit}>
      <Stack gap="xs">
        <Group gap="sm" wrap="nowrap">
          <TextInput
            flex={1}
            size="md"
            type="search"
            aria-label="Поиск вакансий"
            placeholder="Например, kafka или frontend developer"
            value={text}
            onChange={change}
          />
          <Button type="submit" size="md">
            Найти
          </Button>
        </Group>
        <Text size="xs" c="dimmed">
          Слова через пробел — все сразу, <Code>react or vue</Code> — любое из
          них, <Code>python -django</Code> — без слова,{' '}
          <Code>&quot;data engineer&quot;</Code> — точная фраза.
        </Text>
        <Group gap="sm">
          <SegmentedControl
            aria-label="Где искать"
            data={SEARCH_SCOPE_OPTIONS}
            value={scope}
            onChange={selectScope}
          />
          <Select
            aria-label="Сортировка"
            data={searchSortOptionsOf(q)}
            value={sort}
            allowDeselect={false}
            onChange={selectSort}
          />
        </Group>
      </Stack>
    </form>
  );
}
