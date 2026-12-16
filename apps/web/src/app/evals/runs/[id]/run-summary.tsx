'use client';

import {
  Anchor,
  Badge,
  Group,
  Paper,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Title,
  Tooltip,
} from '@mantine/core';
import { Fragment, useCallback, type ReactNode } from 'react';

import type { EvalRun } from '../../evals-model.ts';
import { verdictFor, type Stats } from '../../evals-stats.ts';

export const GRID_COLUMNS = [
  { base: 1, sm: 1 },
  { base: 1, sm: 2 },
  { base: 1, sm: 3 },
] as const;

export function columnsFor(count: number): (typeof GRID_COLUMNS)[number] {
  return (
    GRID_COLUMNS[Math.min(Math.max(count, 1), GRID_COLUMNS.length) - 1] ??
    GRID_COLUMNS[0]
  );
}

type Row = {
  readonly label: string;
  readonly hint: string;
  readonly value: (s: Stats) => string;
  readonly num: (s: Stats) => number | null;
  readonly digits?: number;
  readonly lowerIsBetter?: boolean;
  readonly main?: boolean;
};

const pct = (k: number, n: number) => (n === 0 ? 0 : Math.round((k / n) * 100));
const ofN = (id: string) => (s: Stats) => `${s.byCheck[id] ?? 0} из ${s.n}`;
const numOf = (id: string) => (s: Stats) => s.byCheck[id] ?? 0;

const GROUPS: readonly {
  readonly title: string;
  readonly rows: readonly Row[];
}[] = [
  {
    title: 'Главное',
    rows: [
      {
        label: 'Зачтено попыток',
        hint: 'Попытка зачтена, если выполнены все условия ниже. Ошибки запуска не считаются.',
        value: (s) => `${s.passed} из ${s.n} · ${pct(s.passed, s.n)}%`,
        num: (s) => s.passed,
        main: true,
      },
      {
        label: 'Задачи, решённые во всех повторах',
        hint: 'Надёжность: задача решена каждый раз, а не случайно один раз из трёх (pass^k).',
        value: (s) =>
          s.allRepeatsTasks === null
            ? '— (нужно 2+ повтора)'
            : `${s.allRepeatsTasks} из ${s.tasks}`,
        num: (s) => s.allRepeatsTasks,
        main: true,
      },
    ],
  },
  {
    title: 'Тесты и проверки — сколько попыток прошли',
    rows: [
      {
        label: 'Новые тесты задачи',
        hint: 'Скрытые тесты, которых агент не видел.',
        value: ofN('hidden'),
        num: numOf('hidden'),
      },
      {
        label: 'Старые тесты целы',
        hint: 'Тесты, которые были до задачи.',
        value: ofN('p2p'),
        num: numOf('p2p'),
      },
      {
        label: 'Типы и lint чистые',
        hint: 'check-types и lint без ошибок.',
        value: ofN('checks'),
        num: numOf('checks'),
      },
      {
        label: 'Без новых нарушений Effect',
        hint: 'ast-grep не нашёл новых запрещённых приёмов.',
        value: ofN('effect'),
        num: numOf('effect'),
      },
    ],
  },
  {
    title: 'Судья — сколько раз ответил «да»',
    rows: [
      {
        label: 'J1 · Сделал всё из задачи',
        hint: 'Все пункты задачи выполнены.',
        value: ofN('J1'),
        num: numOf('J1'),
      },
      {
        label: 'J2 · Без лишнего',
        hint: 'Нет запрещённого и лишнего.',
        value: ofN('J2'),
        num: numOf('J2'),
      },
      {
        label: 'J3 · Соблюдает правила',
        hint: 'Нет блокирующих нарушений AGENTS.md.',
        value: ofN('J3'),
        num: numOf('J3'),
      },
      {
        label: 'J4 · Ничего не сломал',
        hint: 'Чужой код и поведение не задеты.',
        value: ofN('J4'),
        num: numOf('J4'),
      },
      {
        label: 'J5 · Качество против эталона',
        hint: 'Средняя оценка 1–5, зачёт от 4.',
        value: (s) => (s.j5 === null ? '—' : `${s.j5.toFixed(1)} из 5`),
        num: (s) => s.j5,
        digits: 1,
      },
      {
        label: '⚠ Судья не уверен',
        hint: '«Не знаю» или ничья считаются «нет». Такие попытки стоит посмотреть глазами.',
        value: (s) => (s.unsure === 0 ? 'нет' : `${s.unsure} попыток`),
        num: (s) => s.unsure,
        lowerIsBetter: true,
      },
    ],
  },
  {
    title: 'Деньги и время',
    rows: [
      {
        label: 'Цена попытки',
        hint: 'В среднем за попытку агента.',
        value: (s) => `$${s.costPerTrial.toFixed(2)}`,
        num: (s) => s.costPerTrial,
        digits: 2,
        lowerIsBetter: true,
      },
      {
        label: 'Всего за конфиг',
        hint: 'Сумма по попыткам.',
        value: (s) => `$${s.costTotal.toFixed(0)}`,
        num: (s) => s.costTotal,
        lowerIsBetter: true,
      },
      {
        label: 'Время попытки',
        hint: 'В среднем, минут.',
        value: (s) => `${Math.round(s.minutes)} мин`,
        num: (s) => Math.round(s.minutes),
        lowerIsBetter: true,
      },
      {
        label: 'Ошибки запуска',
        hint: 'Не дошли до конца, в зачёт не идут.',
        value: (s) => (s.errors === 0 ? 'нет' : String(s.errors)),
        num: (s) => s.errors,
        lowerIsBetter: true,
      },
    ],
  },
];

function Delta({
  value,
  row,
}: {
  readonly value: number;
  readonly row: Row;
}): ReactNode {
  const rounded = Number(value.toFixed(row.digits ?? 0));
  if (rounded === 0) return null;
  const good = row.lowerIsBetter === true ? rounded < 0 : rounded > 0;
  return (
    <Badge
      size="sm"
      variant="light"
      color={good ? 'green' : 'red'}
      ml="xs"
      tt="none"
    >
      {rounded > 0 ? '+' : '−'}
      {Math.abs(rounded).toFixed(row.digits ?? 0)}
    </Badge>
  );
}

export function WhatCompared({
  run,
  configs,
  baseline,
  descriptions,
}: {
  readonly run: EvalRun;
  readonly configs: readonly string[];
  readonly baseline: string;
  readonly descriptions: Readonly<Record<string, string>>;
}): ReactNode {
  const tasks = new Set(run.trials.map((trial) => trial.task)).size;
  return (
    <Paper withBorder p="md" radius="md">
      <Text fw={700} mb="xs">
        Что сравнивали
      </Text>
      <Text size="sm" mb="sm">
        Агент заново решил {tasks} смерженных задач с конфигами:{' '}
        {configs.join(', ')}. Всего {run.trials.length} попыток. Конфиг — набор
        настроек агента: модель, правила, инструменты, промпт.
      </Text>
      <SimpleGrid cols={columnsFor(configs.length)} spacing="sm">
        {configs.map((config) => (
          <Paper
            key={config}
            withBorder
            p="sm"
            radius="md"
            {...(config === baseline ? { bg: 'blue.0' } : {})}
          >
            <Group justify="space-between" wrap="nowrap">
              <Anchor fw={600} href={`/evals/configs/${config}`}>
                {config}
              </Anchor>
              {config === baseline && (
                <Badge size="sm" variant="light">
                  с ним сравниваем
                </Badge>
              )}
            </Group>
            <Text size="xs" c="dimmed" lineClamp={2}>
              {descriptions[config] ?? 'конфига нет в базе (запуск из Actions)'}
            </Text>
          </Paper>
        ))}
      </SimpleGrid>
    </Paper>
  );
}

export function Outcome({
  configs,
  baseline,
  stats,
  running,
  onBaseline,
}: {
  readonly configs: string[];
  readonly baseline: string;
  readonly stats: Readonly<Record<string, Stats>>;
  readonly running: boolean;
  readonly onBaseline: (config: string) => void;
}): ReactNode {
  const base = stats[baseline];
  const missing = configs.some((config) => (stats[config]?.n ?? 0) === 0);
  const choose = useCallback(
    (value: string | null) => {
      if (value !== null) onBaseline(value);
    },
    [onBaseline],
  );
  return (
    <Paper withBorder p="md" radius="md" bg="gray.0">
      <Group justify="space-between" align="flex-start" mb="xs">
        <Title order={3}>Итог</Title>
        {configs.length > 1 && (
          <Select
            size="xs"
            label="С каким конфигом сравнивать"
            data={configs}
            value={baseline}
            onChange={choose}
            allowDeselect={false}
          />
        )}
      </Group>
      {base === undefined || missing ? (
        <Text>
          Пока не у всех конфигов есть готовые попытки. Итог появится, как
          только они будут.
        </Text>
      ) : configs.length === 1 ? (
        <Text>
          {baseline}: зачтено {base.passed} из {base.n} попыток. Сравнивать не с
          чем — в прогоне один конфиг.
        </Text>
      ) : (
        <Stack gap="sm">
          {configs
            .filter((config) => config !== baseline)
            .map((config) => {
              const verdict = verdictFor(
                base,
                stats[config] ?? base,
                baseline,
                config,
              );
              return (
                <Group key={config} wrap="nowrap" align="flex-start">
                  <Badge size="lg" color={verdict.grade.color} tt="none">
                    {config}: {verdict.grade.label}
                  </Badge>
                  <Text>{verdict.text}</Text>
                </Group>
              );
            })}
        </Stack>
      )}
      {running && (
        <Text size="sm" c="orange.8" mt="sm">
          Прогон ещё идёт. Итог может измениться.
        </Text>
      )}
      <Text size="xs" c="dimmed" mt="sm">
        Попыток мало, поэтому разницу в 1 попытку считаем «одинаково»: она может
        быть случайной.
      </Text>
    </Paper>
  );
}

function MetricRow({
  row,
  ordered,
  baseline,
  stats,
}: {
  readonly row: Row;
  readonly ordered: readonly string[];
  readonly baseline: string;
  readonly stats: Readonly<Record<string, Stats>>;
}): ReactNode {
  const base = stats[baseline];
  return (
    <Table.Tr>
      <Table.Td>
        <Tooltip
          label={row.hint}
          multiline
          maw="var(--mantine-breakpoint-xs)"
          position="right"
        >
          <Text
            size="sm"
            fw={row.main === true ? 700 : 400}
            span
            td="underline"
          >
            {row.label}
          </Text>
        </Tooltip>
      </Table.Td>
      {ordered.map((config) => {
        const current = stats[config];
        const ready = current !== undefined && current.n > 0;
        const baseValue = base === undefined ? null : row.num(base);
        const value = ready ? row.num(current) : null;
        return (
          <Table.Td key={config}>
            <Text
              span
              size="sm"
              fw={row.main === true ? 700 : 400}
              {...(ready ? {} : { c: 'dimmed' })}
            >
              {ready ? row.value(current) : 'ждём попытки'}
            </Text>
            {config !== baseline &&
              value !== null &&
              baseValue !== null &&
              (base?.n ?? 0) > 0 && (
                <Delta value={value - baseValue} row={row} />
              )}
          </Table.Td>
        );
      })}
    </Table.Tr>
  );
}

export function Metrics({
  ordered,
  baseline,
  stats,
}: {
  readonly ordered: readonly string[];
  readonly baseline: string;
  readonly stats: Readonly<Record<string, Stats>>;
}): ReactNode {
  return (
    <div>
      <Title order={3} mb="xs">
        Цифры по конфигам
      </Title>
      <Text size="sm" c="dimmed" mb="sm">
        Строки — то, что проверяем у каждой попытки. Плашка — разница с «
        {baseline}»: зелёная — лучше, красная — хуже. Наведи на название строки,
        чтобы увидеть пояснение.
      </Text>
      <Table withTableBorder withColumnBorders>
        <Table.Thead>
          <Table.Tr>
            <Table.Th />
            {ordered.map((config) => (
              <Table.Th key={config}>{config}</Table.Th>
            ))}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {GROUPS.map((group) => (
            <Fragment key={group.title}>
              <Table.Tr>
                <Table.Td colSpan={ordered.length + 1} bg="gray.1">
                  <Text size="xs" fw={700} c="dimmed" tt="uppercase">
                    {group.title}
                  </Text>
                </Table.Td>
              </Table.Tr>
              {group.rows.map((row) => (
                <MetricRow
                  key={row.label}
                  row={row}
                  ordered={ordered}
                  baseline={baseline}
                  stats={stats}
                />
              ))}
            </Fragment>
          ))}
        </Table.Tbody>
      </Table>
    </div>
  );
}
