import {
  Anchor,
  Button,
  Code,
  Group,
  Progress,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import type { ReactNode } from 'react';

import { cancelRun } from '../../actions.ts';
import type { EvalRun } from '../../evals-model.ts';
import { RunStatusBadge, formatDate } from '../../evals-ui.tsx';

export function RunHeader({ run }: Readonly<{ run: EvalRun }>): ReactNode {
  const done = run.trials.filter((trial) => trial.phase === 'done').length;
  const total = run.trials.length;
  return (
    <Stack gap="xs">
      <Group justify="space-between" align="flex-start">
        <Stack gap="xs">
          <Group gap="sm">
            <Title order={1}>Прогон {run.evalId}</Title>
            <RunStatusBadge status={run.status} />
          </Group>
          <Text size="sm" c="dimmed">
            {formatDate(run.startedAt)} · ветка <Code>{run.branch}</Code> ·{' '}
            <Anchor
              href={run.url}
              target="_blank"
              rel="noopener noreferrer"
              inherit
            >
              открыть в GitHub Actions
            </Anchor>
          </Text>
        </Stack>
        {run.status === 'running' && (
          <form action={cancelRun}>
            <input type="hidden" name="id" value={run.id} />
            <Button type="submit" color="red" variant="light">
              Остановить
            </Button>
          </form>
        )}
      </Group>
      {run.status === 'running' && total > 0 && (
        <Stack gap="xs">
          <Text size="sm">
            Готово {done} из {total} попыток. Страница обновляется сама каждые
            15 секунд.
          </Text>
          <Progress value={(done / total) * 100} color="yellow" />
        </Stack>
      )}
    </Stack>
  );
}
