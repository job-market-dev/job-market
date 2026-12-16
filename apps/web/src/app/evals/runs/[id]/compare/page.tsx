import 'diff2html/bundles/css/diff2html.min.css';
import {
  Anchor,
  Breadcrumbs,
  Button,
  Group,
  NativeSelect,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import { Effect } from 'effect';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import { diffHtml } from '../../../evals-diff.ts';
import { trialKeyOf, type EvalTrial } from '../../../evals-model.ts';
import { loadEvalRun } from '../../../evals-runs.ts';
import { runEvals } from '../../../evals-runtime.ts';
import { loadAgentDiff, loadDiffBetween } from '../../../evals-trial.ts';
import { DiffHtml, LoadError, readId } from '../../../evals-ui.tsx';

export const dynamic = 'force-dynamic';

type ComparePageProps = Readonly<{
  params: Promise<{ id: string }>;
  searchParams: Promise<
    Readonly<Record<string, string | string[] | undefined>>
  >;
}>;

type Stored = EvalTrial & { readonly sha: string };

function isStored(trial: EvalTrial): trial is Stored {
  return trial.sha !== null;
}

function labelOf(trial: EvalTrial): string {
  const verdict = trial.result?.verdict === 'passed' ? 'зачтена' : 'не зачтена';
  return `${trial.task} · ${trial.config} · повтор ${trial.repeat} (${verdict})`;
}

const compareTrials = Effect.fn('compareTrials')(function* (
  left: Stored,
  right: Stored,
) {
  const [leftFiles, rightFiles] = yield* Effect.all(
    [loadAgentDiff(left.sha), loadAgentDiff(right.sha)],
    { concurrency: 2 },
  );
  const patches = yield* loadDiffBetween(left.sha, right.sha, [
    ...leftFiles.map((patch) => patch.path),
    ...rightFiles.map((patch) => patch.path),
  ]);
  return diffHtml(patches);
});

const loadComparison = Effect.fn('loadComparison')(function* (
  id: number,
  leftKey: string,
  rightKey: string,
) {
  const run = yield* loadEvalRun(id);
  const trials = run.trials.filter((trial) => isStored(trial));
  const left = trials.find((trial) => trialKeyOf(trial) === leftKey);
  const right = trials.find((trial) => trialKeyOf(trial) === rightKey);
  const html =
    left === undefined || right === undefined
      ? null
      : yield* compareTrials(left, right);
  return { run, trials, html };
});

function pick(value: string | string[] | undefined): string {
  return typeof value === 'string' ? value : '';
}

export default async function EvalComparePage({
  params,
  searchParams,
}: ComparePageProps): Promise<ReactNode> {
  const id = readId((await params).id);
  if (id === undefined) notFound();
  const query = await searchParams;
  const leftKey = pick(query['left']);
  const rightKey = pick(query['right']);
  const result = await runEvals(
    loadComparison(id, leftKey, rightKey),
    'Eval compare',
    { id, left: leftKey, right: rightKey },
  );
  if (result instanceof Error) return <LoadError what="сравнение" />;
  const { run, trials, html } = result;
  const options = trials.map((trial) => (
    <option key={trialKeyOf(trial)} value={trialKeyOf(trial)}>
      {labelOf(trial)}
    </option>
  ));
  return (
    <Stack gap="md">
      <Breadcrumbs>
        <Anchor href="/evals">Прогоны</Anchor>
        <Anchor href={`/evals/runs/${run.id}`}>{run.evalId}</Anchor>
        <Text>Сравнение решений</Text>
      </Breadcrumbs>
      <Title order={1}>Сравнение двух решений</Title>
      <Text size="sm" c="dimmed">
        Слева — код после первой попытки, справа — после второй. Показаны только
        файлы, которые менял хоть один из агентов. Сравнивать можно попытки, уже
        сохранённые в конце прогона.
      </Text>
      <form method="get">
        <Group align="flex-end">
          <NativeSelect name="left" label="Слева" defaultValue={leftKey}>
            {options}
          </NativeSelect>
          <NativeSelect name="right" label="Справа" defaultValue={rightKey}>
            {options}
          </NativeSelect>
          <Button type="submit">Сравнить</Button>
        </Group>
      </form>
      {html === null && <Text c="dimmed">Выбери две попытки.</Text>}
      {html === '' && <Text c="dimmed">Код одинаковый.</Text>}
      {html !== null && html !== '' && <DiffHtml html={html} />}
    </Stack>
  );
}
