'use client';

import { Select } from '@mantine/core';
import { useQueryStates } from 'nuqs';
import { useCallback, useMemo, useTransition } from 'react';
import type { ReactNode } from 'react';

import { configParsers } from './config-url.ts';

export function CompareSelect({
  names,
  current,
}: Readonly<{ names: readonly string[]; current: string }>): ReactNode {
  const [, startTransition] = useTransition();
  const [params, setParams] = useQueryStates(configParsers, {
    shallow: false,
    startTransition,
  });
  const data = useMemo(
    () => names.filter((name) => name !== current),
    [names, current],
  );
  const select = useCallback(
    (value: string | null) => {
      void setParams({ compare: value });
    },
    [setParams],
  );
  return (
    <Select
      label="Сравнить с конфигом"
      placeholder="выберите конфиг"
      data={data}
      value={params.compare}
      onChange={select}
      clearable
      w={280}
    />
  );
}
