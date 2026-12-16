'use client';

import {
  ActionIcon,
  Anchor,
  Badge,
  Button,
  ColorSwatch,
  Group,
  Paper,
  Progress,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Title,
  Tooltip,
} from '@mantine/core';
import { useCallback, useState, type ReactNode } from 'react';

import { EVALS_REPO_URL } from '../../evals-links.ts';
import {
  PHASE_LABEL,
  trialKeyOf,
  type EvalRun,
  type EvalTrial,
} from '../../evals-model.ts';
import {
  checksOf,
  failureReasons,
  isUnsure,
  type Stats,
} from '../../evals-stats.ts';
import { columnsFor } from './run-summary.tsx';

export type TaskInfo = { readonly issue: number; readonly title: string };

function dotColor(trial: EvalTrial): string {
  if (trial.result === null) return trial.phase === 'done' ? 'gray' : 'yellow';
  if (trial.result.verdict === 'passed') return 'green';
  return trial.result.verdict === 'error' ? 'gray' : 'red';
}

function dotLabel(trial: EvalTrial): string {
  const result = trial.result;
  if (result === null)
    return trial.phase === 'done'
      ? `Повтор ${trial.repeat}: результата нет`
      : `Повтор ${trial.repeat}: ${PHASE_LABEL[trial.phase]}`;
  if (result.verdict === 'passed') return `Повтор ${trial.repeat}: зачтён`;
  if (result.verdict === 'error')
    return `Повтор ${trial.repeat}: ошибка запуска, не считается`;
  const fails = checksOf(result).filter((check) => !check.ok);
  return `Повтор ${trial.repeat}: не зачтён — ${fails.map((check) => check.short).join(', ')}`;
}

function Dot({
  runId,
  trial,
}: {
  readonly runId: number;
  readonly trial: EvalTrial;
}): ReactNode {
  const label = dotLabel(trial);
  const unsure = trial.result !== null && isUnsure(trial.result);
  return (
    <Tooltip label={label} multiline maw="var(--mantine-breakpoint-xs)">
      <ActionIcon
        component="a"
        href={`/evals/runs/${runId}/${trialKeyOf(trial)}`}
        aria-label={label}
        radius="xl"
        size="sm"
        variant={trial.result === null ? 'light' : 'filled'}
        color={dotColor(trial)}
      >
        <Text size="xs" fw={700}>
          {unsure ? '!' : trial.repeat}
        </Text>
      </ActionIcon>
    </Tooltip>
  );
}

export function Reasons({
  run,
  ordered,
  stats,
}: {
  readonly run: EvalRun;
  readonly ordered: readonly string[];
  readonly stats: Readonly<Record<string, Stats>>;
}): ReactNode {
  return (
    <div>
      <Title order={3} mb="xs">
        Почему попытки не зачтены
      </Title>
      <Text size="sm" c="dimmed" mb="sm">
        У одной попытки может быть несколько причин сразу, поэтому сумма бывает
        больше числа незачтённых.
      </Text>
      <SimpleGrid cols={columnsFor(ordered.length)}>
        {ordered.map((config) => {
          const trials = run.trials.filter((trial) => trial.config === config);
          const reasons = failureReasons(trials);
          const failed = trials.filter(
            (trial) => trial.result?.verdict === 'failed',
          ).length;
          const n = stats[config]?.n ?? 0;
          return (
            <Paper key={config} withBorder p="md" radius="md">
              <Text fw={600} mb="xs">
                {config}: не зачтено {failed} из {n}
              </Text>
              {reasons.length === 0 && (
                <Text size="sm" c="dimmed">
                  {n === 0 ? 'Пока нет готовых попыток.' : 'Всё зачтено.'}
                </Text>
              )}
              <Stack gap="xs">
                {reasons.map(([reason, count]) => (
                  <div key={reason}>
                    <Group justify="space-between">
                      <Text size="sm">{reason}</Text>
                      <Text size="sm" fw={600}>
                        {count}
                      </Text>
                    </Group>
                    <Progress
                      value={(count / Math.max(failed, 1)) * 100}
                      color="red"
                      size="sm"
                    />
                  </div>
                ))}
              </Stack>
            </Paper>
          );
        })}
      </SimpleGrid>
    </div>
  );
}

const LEGEND = [
  ['green', 'зачтена'],
  ['red', 'не зачтена'],
  ['gray', 'ошибка запуска'],
  ['yellow', 'ещё идёт'],
] as const;

const MODES = [
  { value: 'all', label: 'Все задачи' },
  { value: 'diff', label: 'Где конфиги разошлись' },
  { value: 'failed', label: 'Есть не зачтённые' },
  { value: 'flags', label: '⚠ Судья не уверен' },
] as const;

type Mode = (typeof MODES)[number]['value'];

function isMode(value: string): value is Mode {
  return MODES.some((mode) => mode.value === value);
}

function passedOn(trials: readonly EvalTrial[]): number {
  return trials.filter((trial) => trial.result?.verdict === 'passed').length;
}

function visible(
  mode: Mode,
  trials: readonly EvalTrial[],
  ordered: readonly string[],
): boolean {
  if (mode === 'diff')
    return (
      new Set(
        ordered.map((config) =>
          passedOn(trials.filter((t) => t.config === config)),
        ),
      ).size > 1
    );
  if (mode === 'failed')
    return trials.some((trial) => trial.result?.verdict === 'failed');
  if (mode === 'flags')
    return trials.some(
      (trial) => trial.result !== null && isUnsure(trial.result),
    );
  return true;
}

function TaskCell({
  run,
  task,
  config,
}: {
  readonly run: EvalRun;
  readonly task: string;
  readonly config: string;
}): ReactNode {
  const runId = run.id;
  const trials = run.trials.filter(
    (trial) => trial.task === task && trial.config === config,
  );
  const graded = trials.filter(
    (trial) => trial.result !== null && trial.result.verdict !== 'error',
  );
  const reason = failureReasons(trials)[0];
  return (
    <Table.Td>
      <Group gap="xs" mb="xs">
        {trials.map((trial) => (
          <Dot key={trialKeyOf(trial)} runId={runId} trial={trial} />
        ))}
        <Text size="sm" fw={600}>
          {passedOn(trials)} из {graded.length}
        </Text>
      </Group>
      {reason !== undefined && (
        <Text size="xs" c="red.8">
          {reason[0]}
          {reason[1] > 1 ? ` ×${reason[1]}` : ''}
        </Text>
      )}
    </Table.Td>
  );
}

function TaskRow({
  run,
  task,
  info,
  ordered,
  baseline,
}: {
  readonly run: EvalRun;
  readonly task: string;
  readonly info: TaskInfo | undefined;
  readonly ordered: readonly string[];
  readonly baseline: string;
}): ReactNode {
  const trials = run.trials.filter((trial) => trial.task === task);
  const scores = ordered.map((config) =>
    passedOn(trials.filter((t) => t.config === config)),
  );
  const best = Math.max(...scores);
  const winners = ordered.filter((_, index) => scores[index] === best);
  const compare = trials
    .filter((trial) => trial.sha !== null)
    .slice(0, 2)
    .map((trial) => trialKeyOf(trial));
  return (
    <Table.Tr>
      <Table.Td maw="var(--mantine-breakpoint-xs)">
        <Text size="sm" fw={600}>
          {info?.title ?? `Задача ${task}`}
        </Text>
        <Text size="xs" c="dimmed">
          {info !== undefined && (
            <Anchor
              size="xs"
              href={`${EVALS_REPO_URL}/issues/${info.issue}`}
              target="_blank"
            >
              задача #{info.issue}
            </Anchor>
          )}{' '}
          ·{' '}
          <Anchor
            size="xs"
            href={`${EVALS_REPO_URL}/pull/${task}`}
            target="_blank"
          >
            эталон PR #{task}
          </Anchor>
        </Text>
      </Table.Td>
      {ordered.map((config) => (
        <TaskCell key={config} run={run} task={task} config={config} />
      ))}
      {ordered.length > 1 && (
        <Table.Td>
          {winners.length === ordered.length ? (
            <Text size="sm" c="dimmed">
              одинаково
            </Text>
          ) : (
            <Badge
              variant="light"
              color={winners.includes(baseline) ? 'blue' : 'green'}
              tt="none"
            >
              {winners.join(', ')}
            </Badge>
          )}
        </Table.Td>
      )}
      <Table.Td>
        <Button
          size="compact-xs"
          variant="subtle"
          component="a"
          disabled={compare.length < 2}
          href={`/evals/runs/${run.id}/compare?left=${compare[0] ?? ''}&right=${compare[1] ?? ''}`}
        >
          Сравнить решения
        </Button>
      </Table.Td>
    </Table.Tr>
  );
}

export function Tasks({
  run,
  tasks,
  ordered,
  baseline,
  info,
}: {
  readonly run: EvalRun;
  readonly tasks: readonly string[];
  readonly ordered: readonly string[];
  readonly baseline: string;
  readonly info: Readonly<Record<string, TaskInfo>>;
}): ReactNode {
  const [mode, setMode] = useState<Mode>('all');
  const chooseMode = useCallback((value: string) => {
    if (isMode(value)) setMode(value);
  }, []);
  const shown = tasks.filter((task) =>
    visible(
      mode,
      run.trials.filter((t) => t.task === task),
      ordered,
    ),
  );
  return (
    <div>
      <Group justify="space-between" align="flex-end" mb="xs">
        <div>
          <Title order={3} mb="xs">
            По задачам
          </Title>
          <Group gap="md">
            {LEGEND.map(([color, label]) => (
              <Group key={label} gap="xs">
                <ColorSwatch
                  color={`var(--mantine-color-${color}-6)`}
                  size={12}
                />
                <Text size="xs">{label}</Text>
              </Group>
            ))}
            <Text size="xs" c="dimmed">
              Кружок — одна попытка, цифра — номер повтора, «!» — судья не
              уверен. Клик открывает попытку.
            </Text>
          </Group>
        </div>
        <SegmentedControl
          size="xs"
          value={mode}
          onChange={chooseMode}
          data={MODES}
        />
      </Group>
      <Table withTableBorder withColumnBorders highlightOnHover>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Задача</Table.Th>
            {ordered.map((config) => (
              <Table.Th key={config}>{config}</Table.Th>
            ))}
            {ordered.length > 1 && <Table.Th>Кто лучше</Table.Th>}
            <Table.Th />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {shown.map((task) => (
            <TaskRow
              key={task}
              run={run}
              task={task}
              info={info[task]}
              ordered={ordered}
              baseline={baseline}
            />
          ))}
        </Table.Tbody>
      </Table>
    </div>
  );
}
