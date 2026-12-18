'use client';

import { Group, SegmentedControl, Select } from '@mantine/core';
import { useRouter } from 'next/navigation';
import { useQueryStates } from 'nuqs';
import { useCallback, useEffect, useMemo, useTransition } from 'react';
import type { ReactNode } from 'react';

import { TASK_FILTERS, runParsers } from './run-url.ts';
import type { TaskFilter } from './run-url.ts';

const REFRESH_MS = 15_000;

const FILTER_LABELS: Readonly<Record<TaskFilter, string>> = {
  all: 'Все задачи',
  different: 'Где конфиги разошлись',
  failed: 'Где есть незачтённые',
};

const FILTER_OPTIONS = TASK_FILTERS.map((value) => ({
  value,
  label: FILTER_LABELS[value],
}));

function isTaskFilter(value: string): value is TaskFilter {
  return TASK_FILTERS.some((filter) => filter === value);
}

export function AutoRefresh({
  active,
}: Readonly<{ active: boolean }>): ReactNode {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      router.refresh();
    }, REFRESH_MS);
    return () => {
      clearInterval(timer);
    };
  }, [active, router]);
  return null;
}

export function RunControls({
  configs,
  baseline,
}: Readonly<{
  configs: readonly string[];
  baseline: string | null;
}>): ReactNode {
  const [pending, startTransition] = useTransition();
  const [params, setParams] = useQueryStates(runParsers, {
    shallow: false,
    startTransition,
  });
  const data = useMemo(() => [...configs], [configs]);
  const selectBase = useCallback(
    (value: string | null) => {
      void setParams({ base: value });
    },
    [setParams],
  );
  const selectFilter = useCallback(
    (value: string) => {
      if (isTaskFilter(value)) void setParams({ show: value });
    },
    [setParams],
  );
  return (
    <Group gap="md" align="flex-end" opacity={pending ? 0.6 : 1}>
      <Select
        label="Сравнивать с"
        data={data}
        value={baseline}
        onChange={selectBase}
        allowDeselect={false}
        w={220}
      />
      <SegmentedControl
        data={FILTER_OPTIONS}
        value={params.show}
        onChange={selectFilter}
      />
    </Group>
  );
}
