import { AgentEvals } from '@job-market/agent-evals';
import { Stack, Text, Title } from '@mantine/core';
import { Effect } from 'effect';
import type { ReactNode } from 'react';

import { runEffect } from '../../../runtime.ts';
import { LoadError } from '../evals-errors.tsx';
import { evalsRuntime } from '../evals-runtime.ts';
import { NewRunForm } from './new-run-form.tsx';

export const dynamic = 'force-dynamic';

const loadNewRun = Effect.fn('loadNewEvalRun')(function* () {
  const configs = yield* AgentEvals.EvalConfigs;
  const github = yield* AgentEvals.EvalGitHub;
  const loaded = yield* Effect.all(
    { configs: configs.list(), tasks: github.tasks() },
    { concurrency: 'unbounded' },
  );
  return {
    tasks: loaded.tasks,
    configs: loaded.configs.map(({ name, description }) => ({
      name,
      description,
    })),
  };
});

export default async function NewEvalRunPage(): Promise<ReactNode> {
  const result = await runEffect(evalsRuntime, loadNewRun(), {
    module: 'evals',
    name: 'New eval run page',
  });
  if (result instanceof Error) return <LoadError what="задачи и конфиги" />;
  return (
    <Stack gap="lg">
      <Stack gap="xs">
        <Title order={1}>Новый прогон</Title>
        <Text c="dimmed">
          Каждая попытка — агент решает задачу с настройками конфига, потом
          тесты, проверки и судья сравнивают его код с эталоном. Workflow Evals
          в GitHub Actions запустится из main.
        </Text>
      </Stack>
      <NewRunForm tasks={result.tasks} configs={result.configs} />
    </Stack>
  );
}
