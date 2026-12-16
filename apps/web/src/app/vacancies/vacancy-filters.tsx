'use client';

import type { VacancyFilters } from '@job-market/vacancies';
import { Button, Group, Pill, Radio, Stack } from '@mantine/core';
import { useRouter } from 'next/navigation';
import { useCallback } from 'react';
import type { ReactNode } from 'react';

import {
  VACANCY_FILTERS,
  filterPillsOf,
  serializeFilters,
  withFilter,
} from './vacancy-filters-url.ts';
import type { FilterPill } from './vacancy-filters-url.ts';

type FiltersProps = Readonly<{ filters: VacancyFilters }>;

type FilterEntry = (typeof VACANCY_FILTERS)[number];

function useOpenQuery(): (query: string) => void {
  const router = useRouter();
  return useCallback(
    (query: string) => {
      router.push(query === '' ? '/vacancies' : `/vacancies?${query}`);
    },
    [router],
  );
}

function FilterRadios({
  filters,
  entry,
}: Readonly<{ filters: VacancyFilters; entry: FilterEntry }>): ReactNode {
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
        {options.map(({ value, label }) => (
          <Radio key={value} value={value} label={label} />
        ))}
      </Stack>
    </Radio.Group>
  );
}

export function FilterColumn({ filters }: FiltersProps): ReactNode {
  return (
    <Stack gap="lg">
      {VACANCY_FILTERS.map((entry) => (
        <FilterRadios key={entry.param} filters={filters} entry={entry} />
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
