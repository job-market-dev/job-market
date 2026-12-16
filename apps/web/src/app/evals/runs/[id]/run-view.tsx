'use client';

import { Stack } from '@mantine/core';
import { useMemo, useState, type ReactNode } from 'react';

import type { EvalRun } from '../../evals-model.ts';
import { configsOf, statsOf, tasksOf, type Stats } from '../../evals-stats.ts';
import { Metrics, Outcome, WhatCompared } from './run-summary.tsx';
import { Reasons, Tasks, type TaskInfo } from './run-tasks.tsx';

export function RunView({
  run,
  descriptions,
  info,
}: {
  readonly run: EvalRun;
  readonly descriptions: Readonly<Record<string, string>>;
  readonly info: Readonly<Record<string, TaskInfo>>;
}): ReactNode {
  const configs = useMemo(() => [...configsOf(run)], [run]);
  const [baseline, setBaseline] = useState(configs[0] ?? '');
  const ordered = useMemo(
    () => [baseline, ...configs.filter((config) => config !== baseline)],
    [baseline, configs],
  );
  const stats: Record<string, Stats> = useMemo(
    () =>
      Object.fromEntries(
        configs.map((config) => [config, statsOf(run, config)]),
      ),
    [configs, run],
  );
  const tasks = useMemo(() => tasksOf(run), [run]);
  return (
    <Stack gap="lg">
      <WhatCompared
        run={run}
        configs={configs}
        baseline={baseline}
        descriptions={descriptions}
      />
      <Outcome
        configs={configs}
        baseline={baseline}
        stats={stats}
        running={run.status === 'running'}
        onBaseline={setBaseline}
      />
      <Metrics ordered={ordered} baseline={baseline} stats={stats} />
      <Reasons run={run} ordered={ordered} stats={stats} />
      <Tasks
        run={run}
        tasks={tasks}
        ordered={ordered}
        baseline={baseline}
        info={info}
      />
    </Stack>
  );
}
