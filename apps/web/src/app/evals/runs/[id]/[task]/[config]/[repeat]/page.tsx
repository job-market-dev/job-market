import {
  Alert,
  Anchor,
  Breadcrumbs,
  Button,
  Group,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import { AutoRefresh } from '../../../../../auto-refresh.tsx';
import {
  PHASE_LABEL,
  trialKeyOf,
  type EvalRun,
  type EvalTrial,
} from '../../../../../evals-model.ts';
import { runEvals } from '../../../../../evals-runtime.ts';
import { LoadError, readId } from '../../../../../evals-ui.tsx';
import { loadTrialPage, trialHref } from './trial-data.ts';
import { TrialTabs } from './trial-tabs.tsx';
import { CodeLinks, TrialVerdict } from './trial-verdict.tsx';

export const dynamic = 'force-dynamic';

type TrialParams = { id: string; task: string; config: string; repeat: string };

type TrialPageProps = Readonly<{
  params: Promise<TrialParams>;
  searchParams: Promise<
    Readonly<Record<string, string | string[] | undefined>>
  >;
}>;

function Neighbours({
  run,
  trial,
}: Readonly<{ run: EvalRun; trial: EvalTrial }>): ReactNode {
  const ready = run.trials.filter((item) => item.result !== null);
  const index = ready.findIndex(
    (item) => trialKeyOf(item) === trialKeyOf(trial),
  );
  const previous = ready[index - 1];
  const next = ready[index + 1];
  return (
    <Group>
      <Button
        variant="default"
        component="a"
        href={previous === undefined ? '#' : trialHref(run, previous)}
        disabled={previous === undefined}
      >
        ← Пред.
      </Button>
      <Button
        variant="default"
        component="a"
        href={next === undefined ? '#' : trialHref(run, next)}
        disabled={next === undefined}
      >
        След. →
      </Button>
    </Group>
  );
}

export default async function EvalTrialPage({
  params,
  searchParams,
}: TrialPageProps): Promise<ReactNode> {
  const { id: rawId, task, config, repeat } = await params;
  const id = readId(rawId);
  if (id === undefined) notFound();
  const against =
    (await searchParams)['against'] === 'base' ? 'base' : 'reference';
  const result = await runEvals(
    loadTrialPage(id, `${task}/${config}/${repeat}`, against),
    'Eval trial',
    { id, task, config, repeat },
  );
  if (result instanceof Error) return <LoadError what="попытку" />;
  if (result === null) notFound();
  const { run, trial, logs, diff } = result;
  return (
    <Stack gap="md">
      <AutoRefresh active={trial.sha === null && run.status === 'running'} />
      <Breadcrumbs>
        <Anchor href="/evals">Прогоны</Anchor>
        <Anchor href={`/evals/runs/${run.id}`}>{run.evalId}</Anchor>
        <Text>
          {task} · {config} · повтор {repeat}
        </Text>
      </Breadcrumbs>
      <Group justify="space-between" align="flex-start">
        <Stack gap="xs">
          <Title order={1}>{trial.result?.title ?? `Задача ${task}`}</Title>
          <Text c="dimmed" size="sm">
            конфиг {config} · повтор {repeat}
            {trial.result === null
              ? ` · ${PHASE_LABEL[trial.phase]}`
              : ` · $${(trial.result.cost_usd ?? 0).toFixed(2)} · ${trial.result.num_turns ?? '—'} ходов · ${Math.round(trial.result.duration_s / 60)} мин`}
          </Text>
        </Stack>
        <Neighbours run={run} trial={trial} />
      </Group>
      {trial.result === null ? (
        <Alert color="yellow" title={PHASE_LABEL[trial.phase]}>
          Попытка ещё идёт. Итог появится здесь сам, когда она закончится.
          {trial.jobUrl !== null && (
            <>
              {' '}
              <Anchor
                href={trial.jobUrl}
                target="_blank"
                rel="noopener noreferrer"
                inherit
              >
                Смотреть шаги в GitHub Actions
              </Anchor>
            </>
          )}
        </Alert>
      ) : (
        <>
          <TrialVerdict result={trial.result} />
          <CodeLinks result={trial.result} sha={trial.sha} />
          {trial.sha === null && (
            <Text size="sm" c="dimmed">
              Дифф, лог агента и тесты сохраняются в конце всего прогона и
              появятся здесь после него.
            </Text>
          )}
          <TrialTabs result={trial.result} logs={logs} diff={diff} />
        </>
      )}
    </Stack>
  );
}
