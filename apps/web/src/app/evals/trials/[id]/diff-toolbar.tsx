'use client';

import {
  ActionIcon,
  Group,
  SegmentedControl,
  Select,
  Switch,
  Tooltip,
} from '@mantine/core';
import { useCallback, useMemo } from 'react';
import type { ChangeEvent, ReactNode } from 'react';

import { parseVersion } from './diff-versions.ts';
import type { VersionOption } from './diff-versions.ts';
import { DIFF_VIEWS } from './trial-url.ts';
import type { DiffViewMode } from './trial-url.ts';
import type { DiffParams, SetDiffParams } from './use-diff-params.ts';

const VIEW_OPTIONS = DIFF_VIEWS.map((value) => ({
  value,
  label: value === 'split' ? 'Рядом' : 'Одной колонкой',
}));

function isDiffView(value: string): value is DiffViewMode {
  return DIFF_VIEWS.some((view) => view === value);
}

type DiffToolbarProps = Readonly<{
  versions: readonly VersionOption[];
  left: string;
  right: string;
  params: DiffParams;
  setParams: SetDiffParams;
  wrap: boolean;
  setWrap: (wrap: boolean) => void;
}>;

function VersionSelect({
  label,
  side,
  value,
  versions,
  setParams,
}: Readonly<{
  label: string;
  side: 'left' | 'right';
  value: string;
  versions: readonly VersionOption[];
  setParams: SetDiffParams;
}>): ReactNode {
  const data = useMemo(() => [...versions], [versions]);
  const select = useCallback(
    (next: string | null) => {
      const version = next === null ? null : parseVersion(next);
      if (version !== null) void setParams({ [side]: version });
    },
    [setParams, side],
  );
  return (
    <Select
      label={label}
      data={data}
      value={value}
      onChange={select}
      allowDeselect={false}
      w={300}
    />
  );
}

export function DiffToolbar({
  versions,
  left,
  right,
  params,
  setParams,
  wrap,
  setWrap,
}: DiffToolbarProps): ReactNode {
  const swap = useCallback(() => {
    void setParams({ left: parseVersion(right), right: parseVersion(left) });
  }, [setParams, left, right]);
  const selectView = useCallback(
    (value: string) => {
      if (isDiffView(value)) void setParams({ view: value });
    },
    [setParams],
  );
  const toggleWrap = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      setWrap(event.currentTarget.checked);
    },
    [setWrap],
  );
  const toggleSame = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      void setParams({ same: event.currentTarget.checked || null });
    },
    [setParams],
  );
  return (
    <Group align="flex-end" gap="md">
      <VersionSelect
        label="Слева"
        side="left"
        value={left}
        versions={versions}
        setParams={setParams}
      />
      <Tooltip label="Поменять местами">
        <ActionIcon
          variant="default"
          size="lg"
          mb={2}
          aria-label="Поменять местами"
          onClick={swap}
        >
          ⇄
        </ActionIcon>
      </Tooltip>
      <VersionSelect
        label="Справа"
        side="right"
        value={right}
        versions={versions}
        setParams={setParams}
      />
      <SegmentedControl
        data={VIEW_OPTIONS}
        value={params.view}
        onChange={selectView}
      />
      <Switch label="Переносить строки" checked={wrap} onChange={toggleWrap} />
      <Switch
        label="Показывать одинаковые файлы"
        checked={params.same}
        onChange={toggleSame}
      />
    </Group>
  );
}
