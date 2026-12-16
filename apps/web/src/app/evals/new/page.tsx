import { Stack, Text, Title } from '@mantine/core';
import { Effect } from 'effect';
import type { ReactNode } from 'react';

import { EvalConfigs } from '../evals-configs.ts';
import { listBranches } from '../evals-launch.ts';
import { listEvalRuns } from '../evals-runs.ts';
import { runEvals } from '../evals-runtime.ts';
import { loadEvalTasks } from '../evals-tasks.ts';
import { LoadError } from '../evals-ui.tsx';
import { NewRunForm } from './new-run-form.tsx';

export const dynamic = 'force-dynamic';

const loadNewRunPage = Effect.fn('loadNewRunPage')(function* () {
  const evalConfigs = yield* EvalConfigs;
  return yield* Effect.all(
    {
      tasks: loadEvalTasks(),
      configs: evalConfigs.list(),
      branches: listBranches(),
      runs: listEvalRuns(),
    },
    { concurrency: 'unbounded' },
  );
});

export default async function NewEvalRunPage(): Promise<ReactNode> {
  const result = await runEvals(loadNewRunPage(), 'New eval run');
  return (
    <Stack gap="md">
      <Title order={1}>Новый прогон</Title>
      <Text size="sm" c="dimmed" maw="var(--mantine-breakpoint-sm)">
        Каждая попытка — агент решает одну задачу с одним конфигом в GitHub
        Actions, затем тесты и модель-судья проверяют решение. Статус каждой
        попытки виден на странице прогона сразу.
      </Text>
      {result instanceof Error ? (
        <LoadError what="задачи и конфиги" />
      ) : (
        <NewRunForm
          tasks={result.tasks}
          configs={result.configs}
          branches={result.branches}
          running={result.runs.some((run) => run.status === 'running')}
        />
      )}
    </Stack>
  );
}
