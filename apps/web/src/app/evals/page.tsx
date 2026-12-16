import {
  Anchor,
  Button,
  Code,
  Group,
  Stack,
  Table,
  TableTbody,
  TableTd,
  TableTh,
  TableThead,
  TableTr,
  Text,
  Title,
} from '@mantine/core';
import type { ReactNode } from 'react';

import type { EvalRunSummary } from './evals-model.ts';
import { listEvalRuns } from './evals-runs.ts';
import { runEvals } from './evals-runtime.ts';
import { LoadError, RunStatusBadge, formatDate } from './evals-ui.tsx';

export const dynamic = 'force-dynamic';

function RunsTable({
  runs,
}: Readonly<{ runs: readonly EvalRunSummary[] }>): ReactNode {
  if (runs.length === 0) return <Text c="dimmed">Прогонов пока нет</Text>;
  return (
    <Table highlightOnHover striped>
      <TableThead>
        <TableTr>
          <TableTh>Прогон</TableTh>
          <TableTh>Статус</TableTh>
          <TableTh>Что гоняли</TableTh>
          <TableTh>Ветка</TableTh>
        </TableTr>
      </TableThead>
      <TableTbody>
        {runs.map((run) => (
          <TableTr key={run.id}>
            <TableTd>
              <Anchor fw={600} href={`/evals/runs/${run.id}`}>
                {run.evalId}
              </Anchor>
              <Text size="xs" c="dimmed">
                {formatDate(run.startedAt)}
              </Text>
            </TableTd>
            <TableTd>
              <RunStatusBadge status={run.status} />
            </TableTd>
            <TableTd>
              <Text size="sm">{run.title.replace(/^Evals: /u, '')}</Text>
            </TableTd>
            <TableTd>
              <Code>{run.branch}</Code>
            </TableTd>
          </TableTr>
        ))}
      </TableTbody>
    </Table>
  );
}

export default async function EvalRunsPage(): Promise<ReactNode> {
  const runs = await runEvals(listEvalRuns(), 'Eval runs');
  return (
    <Stack gap="md">
      <Group justify="space-between">
        <Title order={1}>Прогоны</Title>
        <Button component="a" href="/evals/new">
          Новый прогон
        </Button>
      </Group>
      <Text size="sm" c="dimmed">
        Прогон — агент заново решает уже смерженные задачи с разными настройками
        (конфигами), а тесты и модель-судья оценивают результат. Что гоняли:
        задачи × конфиги × повторы.
      </Text>
      {runs instanceof Error ? (
        <LoadError what="прогоны" />
      ) : (
        <RunsTable runs={runs} />
      )}
    </Stack>
  );
}
