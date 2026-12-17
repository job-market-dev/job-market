import { AgentEvals } from '@job-market/agent-evals';
import { Card, Stack, TabsPanel, Text } from '@mantine/core';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import { LoadError } from '../../evals-errors.tsx';
import { DiffPanel } from './diff-panel.tsx';
import { loadTrialPage } from './trial-data.ts';
import { TrialHeader } from './trial-header.tsx';
import {
  ChecksPanel,
  ConfigPanel,
  Conditions,
  JudgePanel,
  LogPanel,
  TaskPanel,
} from './trial-sections.tsx';
import { TrialTabs } from './trial-tabs.tsx';

export const dynamic = 'force-dynamic';

type TrialPageProps = Readonly<{
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

export default async function EvalTrialPage({
  params,
  searchParams,
}: TrialPageProps): Promise<ReactNode> {
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const loaded = await loadTrialPage(id, searchParams);
  if (loaded instanceof Error) return <LoadError what="попытку" />;
  if (loaded === null) notFound();
  const { trial, result, task, issue, config } = loaded;
  return (
    <Stack gap="lg" id="top">
      <TrialHeader trial={trial} result={result} task={task} issue={issue} />

      {result === null ? (
        <Text c="dimmed">
          {trial.status === 'done'
            ? 'Попытка не дошла до оценки: задание упало или было отменено. Подробности — в задании Actions.'
            : 'Итога ещё нет. Дифф появится, когда агент закончит.'}
        </Text>
      ) : (
        <Card withBorder radius="md">
          <Stack gap="sm">
            <Text fw={600}>Условия зачёта</Text>
            <Conditions conditions={AgentEvals.conditionsOf(result)} />
          </Stack>
        </Card>
      )}

      <TrialTabs>
        <TabsPanel value="diff">
          <DiffPanel
            versions={loaded.versions}
            left={loaded.left}
            right={loaded.right}
            pairs={loaded.pairs}
          />
        </TabsPanel>
        <TabsPanel value="judge">
          <JudgePanel judge={result?.judge ?? null} />
        </TabsPanel>
        <TabsPanel value="checks">
          <ChecksPanel result={result} outputs={trial.outputs} />
        </TabsPanel>
        <TabsPanel value="log">
          <LogPanel log={trial.log} prompt={trial.outputs?.prompt ?? null} />
        </TabsPanel>
        <TabsPanel value="task">
          <TaskPanel
            issue={issue}
            instruction={task?.instruction ?? 'Текста задачи нет.'}
          />
        </TabsPanel>
        <TabsPanel value="config">
          {config === null ? (
            <Text c="dimmed">Копии конфига нет.</Text>
          ) : (
            <ConfigPanel config={config} />
          )}
        </TabsPanel>
      </TrialTabs>
    </Stack>
  );
}
