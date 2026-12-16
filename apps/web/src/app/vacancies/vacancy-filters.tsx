'use client';

import type { VacancyFacets, VacancyFilters } from '@job-market/vacancies';
import { Button, Group, Pill, Radio, Stack, Text } from '@mantine/core';
import { useRouter } from 'next/navigation';
import { useCallback, useMemo } from 'react';
import type { ReactNode } from 'react';

import {
  VACANCY_FILTERS,
  countedOptionsOf,
  filterPillsOf,
  serializeFilters,
  withFilter,
} from './vacancy-filters-url.ts';
import type { CountedOption, FilterPill } from './vacancy-filters-url.ts';

type FiltersProps = Readonly<{ filters: VacancyFilters }>;

type FilterEntry = (typeof VACANCY_FILTERS)[number];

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

function CountedRadio({
  option: { value, label, count, disabled },
}: Readonly<{ option: CountedOption }>): ReactNode {
  const countLabel = useMemo(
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
  return <Radio value={value} disabled={disabled} label={countLabel} />;
}

function FilterRadios({
  filters,
  facets,
  entry,
}: FiltersProps & FacetsProps & Readonly<{ entry: FilterEntry }>): ReactNode {
  const openQuery = useOpenQuery();
  const { param, title, anyLabel, options } = entry;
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

export function FilterColumn({
  filters,
  facets,
}: FiltersProps & FacetsProps): ReactNode {
  return (
    <Stack gap="lg">
      {VACANCY_FILTERS.map((entry) => (
        <FilterRadios
          key={entry.param}
          filters={filters}
          facets={facets}
          entry={entry}
        />
      ))}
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

export function FilterPills({ filters }: FiltersProps): ReactNode {
  const openQuery = useOpenQuery();
  const reset = useCallback(() => {
    openQuery('');
  }, [openQuery]);
  const pills = filterPillsOf(filters);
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
