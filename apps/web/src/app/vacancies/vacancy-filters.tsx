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
import { useRouter } from 'next/navigation';
import { useCallback, useMemo } from 'react';
import type { ReactNode } from 'react';

import {
  NO_FILTERS,
  countedOptionsOf,
  filterPillsOf,
  serializeFilters,
  vacancyFiltersOf,
  withFilter,
} from './vacancy-filters-url.ts';
import type { CountedOption, FilterPill } from './vacancy-filters-url.ts';

type FiltersProps = Readonly<{ filters: VacancyFilters }>;

type FilterEntry = ReturnType<typeof vacancyFiltersOf>[number];

type FacetsProps = Readonly<{ facets: VacancyFacets | undefined }>;

function useOpenQuery(): (query: string) => void {
  const router = useRouter();
  return useCallback(
    (query: string) => {
      router.push(query === '' ? '/vacancies' : `/vacancies?${query}`);
    },
    [router],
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
  const openQuery = useOpenQuery();
  const { param, title, options } = entry;
  const select = useCallback(
    (value: string) => {
      openQuery(
        serializeFilters(
          withFilter(filters, param, value === '' ? [] : [value]),
        ),
      );
    },
    [openQuery, filters, param],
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
  const openQuery = useOpenQuery();
  const { param, title, options } = entry;
  const select = useCallback(
    (values: string[]) => {
      openQuery(serializeFilters(withFilter(filters, param, values)));
    },
    [openQuery, filters, param],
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
  const openQuery = useOpenQuery();
  const remove = useCallback(() => {
    openQuery(pill.query);
  }, [openQuery, pill.query]);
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
  const openQuery = useOpenQuery();
  const reset = useCallback(() => {
    openQuery(serializeFilters(NO_FILTERS));
  }, [openQuery]);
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
