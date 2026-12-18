import { AgentEvals } from '@job-market/agent-evals';
import { Group, Stack, Text, Title } from '@mantine/core';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import { LoadError } from '../../evals-errors.tsx';
import { AutoRefresh, RunControls } from './run-controls.tsx';
import { loadRunPage } from './run-data.ts';
import { RunHeader } from './run-header.tsx';
import { ConfigTable, FailureTable, TaskMatrix } from './run-sections.tsx';
import { summarySentence } from './run-view.ts';

export const dynamic = 'force-dynamic';

type RunPageProps = Readonly<{
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

export default async function EvalRunPage({
  params,
  searchParams,
}: RunPageProps): Promise<ReactNode> {
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const result = await loadRunPage(id, searchParams);
  if (result instanceof Error) return <LoadError what="прогон" />;
  if (result === null) notFound();
  const { run, trials, titles, configNames, baseline, rows, tasks, active } =
    result;
  return (
    <Stack gap="xl">
      <AutoRefresh active={active} />
      <RunHeader run={run} active={active} />

      <Stack gap="sm">
        <Title order={2}>Итог</Title>
        <Text>{summarySentence(rows, baseline)}</Text>
        <ConfigTable rows={rows} baseline={baseline} />
        <Text size="xs" c="dimmed">
          Зачтено — попытка прошла скрытые тесты, старые тесты, типы, линтер и
          ast-grep, судья ответил «да» на J1–J4 и поставил качество от{' '}
          {AgentEvals.PASSING_QUALITY}. Ошибки (агент не дошёл до оценки не по
          своей вине) в долю не входят. Разница в одну попытку и меньше
          считается шумом.
        </Text>
      </Stack>

      <Stack gap="sm">
        <Group justify="space-between" align="flex-end">
          <Title order={2}>По задачам</Title>
          <RunControls configs={configNames} baseline={baseline} />
        </Group>
        <Text size="sm" c="dimmed">
          Кружок — одна попытка, цифра — номер повтора. Клик открывает попытку:
          дифф с эталоном, ответы судьи, тесты и лог агента.
        </Text>
        <TaskMatrix
          tasks={tasks}
          titles={titles}
          configs={configNames}
          trials={trials}
        />
      </Stack>

      <Stack gap="sm">
        <Title order={2}>Почему не зачтены</Title>
        <FailureTable configs={configNames} trials={trials} />
      </Stack>
    </Stack>
  );
}
