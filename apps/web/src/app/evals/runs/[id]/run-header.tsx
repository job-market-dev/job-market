import { Alert, Anchor, Badge, Group, Stack, Text, Title } from '@mantine/core';
import type { ReactNode } from 'react';

import {
  RUN_STATUS_COLORS,
  RUN_STATUS_LABELS,
  dateTime,
} from '../../evals-format.ts';
import type { RunData } from './run-data.ts';

export function RunHeader({
  run,
  active,
}: Readonly<Pick<RunData, 'run' | 'active'>>): ReactNode {
  return (
    <>
      <Stack gap="xs">
        <Group gap="sm">
          <Title order={1}>Прогон #{run.id}</Title>
          <Badge
            color={RUN_STATUS_COLORS[run.status]}
            variant="light"
            size="lg"
          >
            {RUN_STATUS_LABELS[run.status]}
          </Badge>
        </Group>
        <Text size="lg">
          {run.goal === '' ? 'Без описания цели' : run.goal}
        </Text>
        <Group gap="lg">
          <Text size="sm" c="dimmed">
            Создан {dateTime(run.createdAt)}
            {run.finishedAt === null
              ? ''
              : ` · закончен ${dateTime(run.finishedAt)}`}
          </Text>
          <Text size="sm" c="dimmed">
            {run.tasks.length} задач × {run.configs.length} конфигов ×{' '}
            {run.repeats} повторов
          </Text>
          {run.githubRunUrl === null ? null : (
            <Anchor href={run.githubRunUrl} target="_blank" size="sm">
              Запуск в GitHub Actions
            </Anchor>
          )}
        </Group>
        {active ? (
          <Text size="sm" c="dimmed">
            Страница обновляется сама раз в 15 секунд.
          </Text>
        ) : null}
      </Stack>
      {run.error === null ? null : (
        <Alert color="red" title="Прогон не дошёл до конца">
          {run.error}
        </Alert>
      )}
    </>
  );
}
