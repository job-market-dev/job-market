import { AgentEvals } from '@job-market/agent-evals';
import {
  Anchor,
  Badge,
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
import { Effect } from 'effect';
import type { ReactNode } from 'react';

import { runEffect } from '../../runtime.ts';
import { LoadError } from './evals-errors.tsx';
import {
  RUN_STATUS_COLORS,
  RUN_STATUS_LABELS,
  dateTime,
} from './evals-format.ts';
import { evalsRuntime } from './evals-runtime.ts';

export const dynamic = 'force-dynamic';

const loadRuns = Effect.fn('loadEvalRuns')(function* () {
  const runs = yield* AgentEvals.EvalRuns;
  const trials = yield* AgentEvals.EvalTrials;
  const list = yield* runs.list();
  const counts = yield* trials.countsByRun(list.map((run) => run.id));
  return { list, counts };
});

function ConfigScores({
  run,
  counts,
}: Readonly<{
  run: AgentEvals.RunSummary;
  counts: readonly AgentEvals.TrialCount[];
}>): ReactNode {
  return (
    <Group gap="xs">
      {run.configs.map((config) => {
        const { passed, graded, pending } = AgentEvals.passCounts(
          counts,
          run.id,
          config.name,
        );
        return (
          <Badge
            key={config.name}
            variant={config.name === run.baselineConfig ? 'filled' : 'light'}
            color="gray"
            tt="none"
          >
            {config.name}: {graded === 0 ? '—' : `${passed}/${graded}`}
            {pending > 0 ? ` · ещё ${pending}` : ''}
          </Badge>
        );
      })}
    </Group>
  );
}

export default async function EvalRunsPage(): Promise<ReactNode> {
  const result = await runEffect(evalsRuntime, loadRuns(), {
    module: 'evals',
    name: 'Eval runs page',
  });
  if (result instanceof Error) return <LoadError what="прогоны" />;
  const { list, counts } = result;
  return (
    <Stack gap="lg">
      <Title order={1}>Прогоны</Title>
      {list.length === 0 ? (
        <Text c="dimmed">
          Прогонов ещё нет. Нажми «Новый прогон», выбери задачи и конфиги.
        </Text>
      ) : (
        <Table striped highlightOnHover>
          <TableThead>
            <TableTr>
              <TableTh>№</TableTh>
              <TableTh>Что проверяли</TableTh>
              <TableTh>Статус</TableTh>
              <TableTh>Зачтено по конфигам</TableTh>
              <TableTh>Задачи × повторы</TableTh>
              <TableTh>Запущен</TableTh>
            </TableTr>
          </TableThead>
          <TableTbody>
            {list.map((run) => (
              <TableTr key={run.id}>
                <TableTd>
                  <Anchor href={`/evals/runs/${run.id}`}>#{run.id}</Anchor>
                </TableTd>
                <TableTd>
                  <Anchor href={`/evals/runs/${run.id}`} c="inherit">
                    {run.goal === '' ? 'без описания' : run.goal}
                  </Anchor>
                </TableTd>
                <TableTd>
                  <Badge color={RUN_STATUS_COLORS[run.status]} variant="light">
                    {RUN_STATUS_LABELS[run.status]}
                  </Badge>
                </TableTd>
                <TableTd>
                  <ConfigScores run={run} counts={counts} />
                </TableTd>
                <TableTd>
                  {run.tasks.join(', ')} × {run.repeats}
                </TableTd>
                <TableTd>{dateTime(run.createdAt)}</TableTd>
              </TableTr>
            ))}
          </TableTbody>
        </Table>
      )}
    </Stack>
  );
}
