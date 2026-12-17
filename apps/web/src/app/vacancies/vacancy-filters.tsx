'use client';

import type {
  CompanyOption,
  VacancyFacets,
  VacancyFilters,
} from '@job-market/vacancies';
import {
  Button,
  Checkbox,
  Group,
  Pill,
  Radio,
  Stack,
  Text,
} from '@mantine/core';
import { useQueryStates } from 'nuqs';
import { useCallback, useMemo, useTransition } from 'react';
import type { ReactNode } from 'react';

import {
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

type FiltersProps = Readonly<{ filters: VacancyFilters }>;

type FilterEntry = ReturnType<typeof vacancyFiltersOf>[number];

type FacetsProps = Readonly<{ facets: VacancyFacets | undefined }>;

function useSetFilter(): (
  param: FilterParam | null,
  values?: readonly string[],
) => void {
  const [, startTransition] = useTransition();
  const [, setSearch] = useQueryStates(searchParsers, {
    shallow: false,
    history: 'push',
    startTransition,
  });
  return useCallback(
    (param, values = []) => {
      void setSearch(
        param === null ? null : { [param]: [...values], page: null },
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
  Readonly<{ companies: readonly CompanyOption[] }>): ReactNode {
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
