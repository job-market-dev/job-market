import { AgentEvals } from '@job-market/agent-evals/client';
import {
  ActionIcon,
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
  Tooltip,
} from '@mantine/core';
import type { ReactNode } from 'react';

import {
  VERDICT_COLORS,
  VERDICT_LABELS,
  minutes,
  percent,
  percentPoints,
  score,
  usd,
} from '../../evals-format.ts';
import type { ConfigRow } from './run-view.ts';

const COMPARISON_COLORS = {
  better: 'teal',
  worse: 'red',
  same: 'gray',
} as const;

export function ConfigTable({
  rows,
  baseline,
}: Readonly<{
  rows: readonly ConfigRow[];
  baseline: string | null;
}>): ReactNode {
  return (
    <Table withTableBorder>
      <TableThead>
        <TableTr>
          <TableTh>Конфиг</TableTh>
          <TableTh>Зачтено</TableTh>
          <TableTh>Против {baseline ?? 'базового'}</TableTh>
          <TableTh>Качество (судья, 1–5)</TableTh>
          <TableTh>Цена попытки</TableTh>
          <TableTh>Время попытки</TableTh>
          <TableTh>Ошибки</TableTh>
          <TableTh>Ещё идут</TableTh>
        </TableTr>
      </TableThead>
      <TableTbody>
        {rows.map((row) => (
          <TableTr key={row.config}>
            <TableTd>
              <Tooltip
                label={row.description}
                multiline
                w={360}
                disabled={row.description === ''}
              >
                <Anchor href={`/evals/configs/${row.config}`} fw={600}>
                  {row.config}
                </Anchor>
              </Tooltip>
            </TableTd>
            <TableTd>
              {row.passed} из {row.done - row.errors} · {percent(row.passRate)}
            </TableTd>
            <TableTd>
              {row.config === baseline ? (
                <Text size="sm" c="dimmed">
                  базовый
                </Text>
              ) : row.delta === null ? (
                '—'
              ) : (
                <Badge
                  color={COMPARISON_COLORS[row.comparison]}
                  variant="light"
                  tt="none"
                >
                  {percentPoints(row.delta)}
                </Badge>
              )}
            </TableTd>
            <TableTd>{score(row.quality)}</TableTd>
            <TableTd>{usd(row.costUsd)}</TableTd>
            <TableTd>{minutes(row.durationS)}</TableTd>
            <TableTd>{row.errors}</TableTd>
            <TableTd>{row.total - row.done}</TableTd>
          </TableTr>
        ))}
      </TableTbody>
    </Table>
  );
}

export function FailureTable({
  configs,
  trials,
}: Readonly<{
  configs: readonly string[];
  trials: readonly AgentEvals.TrialSummary[];
}>): ReactNode {
  const byConfig = new Map(
    configs.map((config) => [
      config,
      AgentEvals.failureCounts(
        trials.filter((trial) => trial.config === config),
      ),
    ]),
  );
  const reasons = [
    ...new Set(
      [...byConfig.values()].flatMap((counts) => Array.from(counts.keys())),
    ),
  ];
  if (reasons.length === 0)
    return <Text c="dimmed">Незачтённых попыток нет.</Text>;
  return (
    <Table withTableBorder>
      <TableThead>
        <TableTr>
          <TableTh>Что не выполнено</TableTh>
          {configs.map((config) => (
            <TableTh key={config}>{config}</TableTh>
          ))}
        </TableTr>
      </TableThead>
      <TableTbody>
        {reasons.map((reason) => (
          <TableTr key={reason}>
            <TableTd>{reason}</TableTd>
            {configs.map((config) => (
              <TableTd key={config}>
                {byConfig.get(config)?.get(reason) ?? 0}
              </TableTd>
            ))}
          </TableTr>
        ))}
      </TableTbody>
    </Table>
  );
}

function trialHint(trial: AgentEvals.TrialSummary): string {
  const label = AgentEvals.trialLabel(trial);
  if (trial.status === 'queued') return `${label}: ждёт очереди`;
  if (trial.status === 'running') return `${label}: агент работает`;
  if (trial.verdict === null) return label;
  const failed =
    trial.result === null
      ? []
      : AgentEvals.conditionsOf(trial.result).filter(
          (item) => item.ok === false,
        );
  const reasons = failed.map((item) => item.label).join(', ');
  return `${label}: ${VERDICT_LABELS[trial.verdict]}${reasons === '' ? '' : ` — ${reasons}`}`;
}

function TrialDot({
  trial,
}: Readonly<{ trial: AgentEvals.TrialSummary }>): ReactNode {
  const color =
    trial.verdict === null
      ? trial.status === 'running'
        ? 'blue'
        : 'gray'
      : VERDICT_COLORS[trial.verdict];
  const variant =
    trial.status === 'done'
      ? 'filled'
      : trial.status === 'running'
        ? 'light'
        : 'outline';
  return (
    <Tooltip label={trialHint(trial)} multiline w={320}>
      <ActionIcon
        component="a"
        href={`/evals/trials/${trial.id}`}
        radius="xl"
        size="lg"
        color={color}
        variant={variant}
        aria-label={trialHint(trial)}
      >
        {trial.repeat}
      </ActionIcon>
    </Tooltip>
  );
}

export function TaskMatrix({
  tasks,
  titles,
  configs,
  trials,
}: Readonly<{
  tasks: readonly string[];
  titles: ReadonlyMap<string, string>;
  configs: readonly string[];
  trials: readonly AgentEvals.TrialSummary[];
}>): ReactNode {
  if (tasks.length === 0)
    return <Text c="dimmed">Под фильтр задачи не попали.</Text>;
  return (
    <Table withTableBorder verticalSpacing="sm">
      <TableThead>
        <TableTr>
          <TableTh>Задача</TableTh>
          {configs.map((config) => (
            <TableTh key={config}>{config}</TableTh>
          ))}
        </TableTr>
      </TableThead>
      <TableTbody>
        {tasks.map((task) => (
          <TableTr key={task}>
            <TableTd>
              <Stack gap={0}>
                <Text fw={600}>{task}</Text>
                <Text size="sm" c="dimmed">
                  {titles.get(task) ?? ''}
                </Text>
              </Stack>
            </TableTd>
            {configs.map((config) => (
              <TableTd key={config}>
                <Group gap="xs">
                  {trials
                    .filter(
                      (trial) => trial.task === task && trial.config === config,
                    )
                    .map((trial) => (
                      <TrialDot key={trial.id} trial={trial} />
                    ))}
                </Group>
              </TableTd>
            ))}
          </TableTr>
        ))}
      </TableTbody>
    </Table>
  );
}
