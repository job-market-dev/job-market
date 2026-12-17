import { AgentEvals } from '@job-market/agent-evals';
import { Anchor, Badge, Group, Stack, Text, Title } from '@mantine/core';
import type { ReactNode } from 'react';

import {
  VERDICT_COLORS,
  VERDICT_LABELS,
  minutes,
  usd,
} from '../../evals-format.ts';
import type { TrialData } from './trial-data.ts';

const REPOSITORY_URL = 'https://github.com/job-market-dev/job-market';

export function TrialHeader({
  trial,
  result,
  task,
  issue,
}: Readonly<
  Pick<TrialData, 'trial' | 'result' | 'task' | 'issue'>
>): ReactNode {
  return (
    <Stack gap="xs">
      <Group gap="xs">
        <Anchor href={`/evals/runs/${trial.runId}`} size="sm">
          Прогон #{trial.runId}
        </Anchor>
        <Text size="sm" c="dimmed">
          › задача {trial.task} › {AgentEvals.trialLabel(trial)}
        </Text>
      </Group>
      <Group gap="sm">
        <Title order={1}>
          Задача {trial.task}: {task?.title ?? result?.title ?? ''}
        </Title>
        {trial.verdict === null ? (
          <Badge variant="outline" size="lg">
            {trial.status === 'running' ? 'агент работает' : 'в очереди'}
          </Badge>
        ) : (
          <Badge color={VERDICT_COLORS[trial.verdict]} size="lg">
            {VERDICT_LABELS[trial.verdict]}
          </Badge>
        )}
      </Group>
      <Group gap="lg">
        <Text size="sm">
          Конфиг <b>{trial.config}</b>, повтор {trial.repeat}
        </Text>
        <Text size="sm" c="dimmed">
          {usd(result?.cost_usd ?? null)} ·{' '}
          {minutes(result?.duration_s ?? null)} · ходов{' '}
          {result?.num_turns ?? '—'} · {result?.model ?? 'модель —'}
        </Text>
        {trial.jobUrl === null ? null : (
          <Anchor href={trial.jobUrl} target="_blank" size="sm">
            Задание в Actions
          </Anchor>
        )}
        {issue === 0 ? null : (
          <Anchor
            href={`${REPOSITORY_URL}/issues/${issue}`}
            target="_blank"
            size="sm"
          >
            Issue #{issue}
          </Anchor>
        )}
        {task === undefined ? null : (
          <Anchor
            href={`${REPOSITORY_URL}/commit/${task.reference_sha}`}
            target="_blank"
            size="sm"
          >
            Эталон на GitHub
          </Anchor>
        )}
      </Group>
      {result?.agent_reason === undefined ||
      result.agent_reason === null ? null : (
        <Text size="sm" c="dimmed">
          Агент о себе: {result.agent_reason}
        </Text>
      )}
    </Stack>
  );
}
