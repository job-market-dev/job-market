import { Stack, Text } from '@mantine/core';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import { AutoRefresh } from '../../auto-refresh.tsx';
import { runEvals } from '../../evals-runtime.ts';
import { LoadError, readId } from '../../evals-ui.tsx';
import { loadRunPage } from './run-data.ts';
import { RunHeader } from './run-header.tsx';
import { RunView } from './run-view.tsx';

export const dynamic = 'force-dynamic';

type RunPageProps = Readonly<{ params: Promise<{ id: string }> }>;

export default async function EvalRunPage({
  params,
}: RunPageProps): Promise<ReactNode> {
  const id = readId((await params).id);
  if (id === undefined) notFound();
  const result = await runEvals(loadRunPage(id), 'Eval run', { id });
  if (result instanceof Error) return <LoadError what="прогон" />;
  const { run, descriptions, info } = result;
  return (
    <Stack gap="lg">
      <AutoRefresh active={run.status === 'running'} />
      <RunHeader run={run} />
      {run.trials.length === 0 ? (
        <Text c="dimmed">
          Попытки ещё не начались: GitHub готовит список заданий.
        </Text>
      ) : (
        <RunView run={run} descriptions={descriptions} info={info} />
      )}
    </Stack>
  );
}
