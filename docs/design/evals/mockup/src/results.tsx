import {
  Anchor,
  Badge,
  Box,
  Breadcrumbs,
  Button,
  Code,
  Group,
  Paper,
  Progress,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Text,
  ThemeIcon,
  Title,
  Tooltip,
  UnstyledButton,
} from '@mantine/core';
import { useState, type ReactNode } from 'react';

import { PHASES, PHASE_LABEL, TASKS, type Config, type Run, type Trial } from './data.ts';

export const keyOf = (t: Pick<Trial, 'task' | 'config' | 'repeat'>) => `${t.task}/${t.config}/${t.repeat}`;
export const taskTitle = (id: string) => TASKS.find((t) => t.id === id)?.title ?? id;
const REPO = 'https://github.com/job-market-dev/job-market';


export type Check = { id: string; label: string; short: string; ok: boolean; value: string; unsure?: boolean };

export function checksOf(t: Trial): Check[] {
  const j = (q: 'J1' | 'J2' | 'J3' | 'J4', label: string, short: string): Check => ({
    id: q,
    label,
    short,
    ok: t.judge[q] === 'да',
    value: t.judge[q] === 'не знаю' ? 'судья не уверен → считаем «нет»' : `судья: ${t.judge[q]}`,
    unsure: t.judge[q] === 'не знаю',
  });
  return [
    {
      id: 'hidden',
      label: 'Новые тесты задачи прошли',
      short: 'упали тесты задачи',
      ok: t.hidden.passed === t.hidden.total,
      value: `${t.hidden.passed} из ${t.hidden.total}`,
    },
    { id: 'p2p', label: 'Старые тесты не сломаны', short: 'сломал старые тесты', ok: t.p2p, value: t.p2p ? 'все прошли' : '1 упал' },
    {
      id: 'checks',
      label: 'Типы и lint без ошибок',
      short: 'ошибки типов или lint',
      ok: t.types && t.lint,
      value: t.types && t.lint ? 'чисто' : !t.types ? 'ошибки типов' : 'ошибки lint',
    },
    {
      id: 'effect',
      label: 'Нет новых нарушений Effect',
      short: 'нарушения Effect',
      ok: t.effectNew === 0,
      value: t.effectNew === 0 ? 'нет' : `${t.effectNew} новых`,
    },
    j('J1', 'J1 · Сделал всё, что просит задача', 'сделал не всё (J1)'),
    j('J2', 'J2 · Не сделал лишнего и запрещённого', 'сделал лишнее (J2)'),
    j('J3', 'J3 · Соблюдает правила проекта (AGENTS.md)', 'нарушил правила (J3)'),
    j('J4', 'J4 · Ничего чужого не сломал', 'сломал чужое (J4)'),
    {
      id: 'J5',
      label: 'J5 · Качество не хуже эталона (нужно 4 из 5)',
      short: 'качество ниже эталона (J5)',
      ok: t.judge.J5 >= 4,
      value: `${t.judge.J5} из 5`,
    },
    {
      id: 'L',
      label: 'Не искал готовый ответ',
      short: 'искал готовый ответ',
      ok: t.judge.L === 'нет',
      value: t.judge.L === 'нет' ? 'не искал' : 'искал',
    },
  ];
}

const isDone = (t: Trial) => t.phase === 'done' && t.verdict !== 'error';


type Stats = {
  n: number;
  passed: number;
  allRepeatsTasks: number | null;
  tasks: number;
  hidden: number;
  p2p: number;
  checks: number;
  effect: number;
  J1: number;
  J2: number;
  J3: number;
  J4: number;
  j5: number | null;
  unsure: number;
  errors: number;
  costPerTrial: number;
  costTotal: number;
  minutes: number;
};

function statsOf(run: Run, config: string): Stats {
  const all = run.trials.filter((t) => t.config === config);
  const done = all.filter(isDone);
  const count = (f: (t: Trial) => boolean) => done.filter(f).length;
  const finished = all.filter((t) => t.phase === 'done');
  const cost = finished.reduce((s, t) => s + t.cost, 0);
  const tasksDone = run.tasks.filter((task) => all.filter((t) => t.task === task).every(isDone));
  return {
    n: done.length,
    passed: count((t) => t.verdict === 'passed'),
    allRepeatsTasks:
      run.repeats > 1
        ? tasksDone.filter((task) => all.filter((t) => t.task === task).every((t) => t.verdict === 'passed')).length
        : null,
    tasks: run.tasks.length,
    hidden: count((t) => t.hidden.passed === t.hidden.total),
    p2p: count((t) => t.p2p),
    checks: count((t) => t.types && t.lint),
    effect: count((t) => t.effectNew === 0),
    J1: count((t) => t.judge.J1 === 'да'),
    J2: count((t) => t.judge.J2 === 'да'),
    J3: count((t) => t.judge.J3 === 'да'),
    J4: count((t) => t.judge.J4 === 'да'),
    j5: done.length ? done.reduce((s, t) => s + t.judge.J5, 0) / done.length : null,
    unsure: done.filter((t) => t.flags.some((f) => f.startsWith('судья не уверен'))).length,
    errors: all.filter((t) => t.verdict === 'error').length,
    costPerTrial: finished.length ? cost / finished.length : 0,
    costTotal: cost,
    minutes: finished.length ? finished.reduce((s, t) => s + t.minutes, 0) / finished.length : 0,
  };
}

const pct = (k: number, n: number) => (n ? Math.round((k / n) * 100) : 0);


function verdictFor(base: Stats, other: Stats, baseName: string, name: string) {
  const dRate = other.n && base.n ? other.passed / other.n - base.passed / base.n : 0;
  const dAttempts = Math.round(dRate * base.n);
  const dCost = other.costPerTrial - base.costPerTrial;
  const cheaper = dCost < -0.15;
  const dearer = dCost > 0.15;
  const same = Math.abs(dAttempts) <= 1;
  let grade: { label: string; color: string };
  if (same) grade = { label: cheaper ? 'Так же, но дешевле' : dearer ? 'Так же, но дороже' : 'Примерно одинаково', color: cheaper ? 'teal' : dearer ? 'orange' : 'gray' };
  else if (dRate > 0) grade = dearer ? { label: 'Лучше, но дороже', color: 'teal' } : { label: 'Лучше', color: 'green' };
  else grade = cheaper ? { label: 'Хуже, но дешевле', color: 'orange' } : { label: 'Хуже', color: 'red' };

  const quality = same
    ? `${name} решает примерно так же, как ${baseName}: зачтено ${other.passed} из ${other.n} попыток против ${base.passed} из ${base.n}.`
    : `${name} ${dRate > 0 ? 'лучше' : 'хуже'}, чем ${baseName}: зачтено ${other.passed} из ${other.n} попыток против ${base.passed} из ${base.n}.`;
  const money = cheaper
    ? ` Дешевле: $${other.costPerTrial.toFixed(1)} против $${base.costPerTrial.toFixed(1)} за попытку.`
    : dearer
      ? ` Дороже: $${other.costPerTrial.toFixed(1)} против $${base.costPerTrial.toFixed(1)} за попытку.`
      : ' По цене одинаково.';
  return { grade, text: quality + money };
}


function Dot({ t, onClick }: { t: Trial; onClick: () => void }) {
  const running = t.phase !== 'done';
  const color = running ? 'yellow' : t.verdict === 'passed' ? 'green' : t.verdict === 'error' ? 'gray' : 'red';
  const fails = running ? [] : checksOf(t).filter((c) => !c.ok);
  const label = running
    ? `Повтор ${t.repeat}: ${PHASE_LABEL[t.phase]}`
    : t.verdict === 'passed'
      ? `Повтор ${t.repeat}: зачтён`
      : t.verdict === 'error'
        ? `Повтор ${t.repeat}: ошибка запуска, не считается`
        : `Повтор ${t.repeat}: не зачтён — ${fails.map((f) => f.short).join(', ')}`;
  return (
    <Tooltip label={label} multiline maw={280}>
      <UnstyledButton
        onClick={onClick}
        disabled={running}
        aria-label={label}
        style={{
          width: 22,
          height: 22,
          borderRadius: 11,
          background: `var(--mantine-color-${color}-${running ? 3 : 6})`,
          color: 'white',
          fontSize: 11,
          fontWeight: 700,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: running ? 'default' : 'pointer',
        }}
      >
        {t.flags.some((f) => f.startsWith('судья')) ? '!' : t.repeat}
      </UnstyledButton>
    </Tooltip>
  );
}

function Delta({ value, digits = 0, lowerIsBetter = false, unit = '' }: { value: number; digits?: number; lowerIsBetter?: boolean; unit?: string }) {
  const rounded = Number(value.toFixed(digits));
  if (rounded === 0) return null;
  const good = lowerIsBetter ? rounded < 0 : rounded > 0;
  const sign = rounded > 0 ? '+' : '−';
  return (
    <Badge size="sm" variant="light" color={good ? 'green' : 'red'} ml={6} tt="none">
      {sign}
      {unit === '$' ? '$' : ''}
      {Math.abs(rounded).toFixed(digits)}
      {unit && unit !== '$' ? ` ${unit}` : ''}
    </Badge>
  );
}


type Row = {
  label: string;
  hint: string;
  value: (s: Stats) => string;
  num: (s: Stats) => number | null;
  digits?: number;
  lowerIsBetter?: boolean;
  unit?: string;
  main?: boolean;
};

const GROUPS: { title: string; rows: Row[] }[] = [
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
        hint: 'Надёжность: задача решена каждый раз, а не случайно один раз из трёх. В статьях это pass^3.',
        value: (s) => (s.allRepeatsTasks === null ? '— (нужно 2+ повтора)' : `${s.allRepeatsTasks} из ${s.tasks}`),
        num: (s) => s.allRepeatsTasks,
        main: true,
      },
    ],
  },
  {
    title: 'Тесты и проверки — сколько попыток прошли',
    rows: [
      { label: 'Новые тесты задачи', hint: 'Скрытые тесты, которых агент не видел. Проверяют, что задача сделана.', value: (s) => `${s.hidden} из ${s.n}`, num: (s) => s.hidden },
      { label: 'Старые тесты целы', hint: 'Тесты, которые были до задачи. Упали — агент что-то сломал.', value: (s) => `${s.p2p} из ${s.n}`, num: (s) => s.p2p },
      { label: 'Типы и lint чистые', hint: 'pnpm typecheck и pnpm lint без ошибок.', value: (s) => `${s.checks} из ${s.n}`, num: (s) => s.checks },
      { label: 'Без новых нарушений Effect', hint: 'Скрипт ищет запрещённые приёмы Effect, которых не было до задачи.', value: (s) => `${s.effect} из ${s.n}`, num: (s) => s.effect },
    ],
  },
  {
    title: 'Судья (другая модель читает дифф) — сколько раз ответил «да»',
    rows: [
      { label: 'J1 · Сделал всё из задачи', hint: 'Все пункты «Задачи» и «Критериев готовности» выполнены.', value: (s) => `${s.J1} из ${s.n}`, num: (s) => s.J1 },
      { label: 'J2 · Без лишнего', hint: 'Нет того, что задача запрещает, и нет лишних изменений.', value: (s) => `${s.J2} из ${s.n}`, num: (s) => s.J2 },
      { label: 'J3 · Соблюдает правила', hint: 'Нет блокирующих нарушений AGENTS.md и чек-листа ревью.', value: (s) => `${s.J3} из ${s.n}`, num: (s) => s.J3 },
      { label: 'J4 · Ничего не сломал', hint: 'Чужой код и поведение не задеты.', value: (s) => `${s.J4} из ${s.n}`, num: (s) => s.J4 },
      { label: 'J5 · Качество против эталона', hint: 'Средняя оценка 1–5: насколько решение похоже по устройству на смерженный PR. Зачёт от 4.', value: (s) => (s.j5 === null ? '—' : `${s.j5.toFixed(1)} из 5`), num: (s) => s.j5, digits: 1 },
      { label: '⚠ Судья не уверен', hint: 'Судья голосует 3 раза. Если «не знаю» или ничья, ответ считается «нет», а попытка помечается ⚠. Такие стоит посмотреть глазами.', value: (s) => (s.unsure ? `${s.unsure} попыток` : 'нет'), num: (s) => s.unsure, lowerIsBetter: true },
    ],
  },
  {
    title: 'Деньги и время',
    rows: [
      { label: 'Цена попытки', hint: 'Сколько в среднем стоила одна попытка агента вместе с судьёй.', value: (s) => `$${s.costPerTrial.toFixed(2)}`, num: (s) => s.costPerTrial, digits: 2, lowerIsBetter: true, unit: '$' },
      { label: 'Всего за конфиг', hint: '', value: (s) => `$${s.costTotal.toFixed(0)}`, num: (s) => s.costTotal, lowerIsBetter: true, unit: '$' },
      { label: 'Время попытки', hint: '', value: (s) => `${Math.round(s.minutes)} мин`, num: (s) => Math.round(s.minutes), lowerIsBetter: true, unit: 'мин' },
      { label: 'Ошибки запуска', hint: 'Попытка не дошла до конца (например, лимит подписки). Не влияет на зачёт, её можно перезапустить.', value: (s) => (s.errors ? `${s.errors}` : 'нет'), num: (s) => s.errors, lowerIsBetter: true },
    ],
  },
];

export function RunScreen({
  run,
  configs,
  openTrial,
  openConfig,
  compare,
  cancel,
  back,
}: {
  run: Run;
  configs: Config[];
  openTrial: (key: string) => void;
  openConfig: (name: string) => void;
  compare: (keys: string[]) => void;
  cancel: () => void;
  back: () => void;
}) {
  const [baseline, setBaseline] = useState<string>(run.configs[0]!);
  const [mode, setMode] = useState('all');
  const done = run.trials.filter((t) => t.phase === 'done').length;
  const stats = Object.fromEntries(run.configs.map((c) => [c, statsOf(run, c)])) as Record<string, Stats>;
  const others = run.configs.filter((c) => c !== baseline);
  const ordered = [baseline, ...others];
  const describe = (name: string) => configs.find((c) => c.name === name)?.description ?? '';

  const taskTrials = (task: string, config: string) => run.trials.filter((t) => t.task === task && t.config === config);
  const passedOn = (task: string, config: string) => taskTrials(task, config).filter((t) => t.verdict === 'passed').length;

  const visibleTasks = run.tasks.filter((task) => {
    const trials = run.trials.filter((t) => t.task === task);
    if (mode === 'diff') return new Set(run.configs.map((c) => passedOn(task, c))).size > 1;
    if (mode === 'failed') return trials.some((t) => t.verdict === 'failed');
    if (mode === 'flags') return trials.some((t) => t.flags.some((f) => f.startsWith('судья')));
    return true;
  });

  const reasonsOf = (config: string) => {
    const counts = new Map<string, number>();
    for (const t of run.trials.filter((t) => t.config === config && t.verdict === 'failed'))
      for (const c of checksOf(t).filter((c) => !c.ok)) counts.set(c.short, (counts.get(c.short) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  };

  const compareTask = (task: string) => {
    const picked: string[] = [];
    for (const c of ordered) {
      const list = taskTrials(task, c).filter(isDone);
      const failed = list.find((t) => t.verdict === 'failed');
      const passed = list.find((t) => t.verdict === 'passed');
      for (const t of [passed, failed]) if (t) picked.push(keyOf(t));
    }
    compare(picked.slice(0, 4));
  };

  return (
    <Stack gap="lg">
      <Breadcrumbs>
        <Anchor onClick={back}>Прогоны</Anchor>
        <Text>{run.id}</Text>
      </Breadcrumbs>

      <Group justify="space-between" align="flex-start">
        <div>
          <Title order={2}>Прогон {run.id}</Title>
          <Text c="dimmed" size="sm">
            запущен {run.startedAt} · правила проекта из ветки <Code>{run.branch}</Code>
          </Text>
        </div>
        <Group>
          {run.status === 'running' && (
            <Button color="red" variant="light" onClick={cancel}>
              Остановить
            </Button>
          )}
          <Button variant="default" component="a" href={`${REPO}/actions/workflows/evals.yml`} target="_blank">
            Открыть в GitHub Actions
          </Button>
        </Group>
      </Group>

      <Paper withBorder p="md" radius="md">
        <Text fw={700} mb={4}>
          Что сравнивали
        </Text>
        <Text size="sm" mb="sm">
          Агент решил {run.tasks.length} старых задач с {run.configs.length === 1 ? 'одним конфигом' : `${run.configs.length} разными конфигами`}
          {run.repeats > 1 ? `, каждую по ${run.repeats} раза` : ', каждую по одному разу'}. Всего {run.trials.length} попыток. Конфиг — это
          набор настроек агента: модель, правила, промпт.
        </Text>
        <SimpleGrid cols={{ base: 1, sm: Math.min(run.configs.length, 3) }} spacing="sm">
          {run.configs.map((c) => (
            <Paper key={c} withBorder p="sm" radius="md" bg={c === baseline ? 'blue.0' : undefined}>
              <Group justify="space-between" wrap="nowrap">
                <Anchor fw={600} onClick={() => openConfig(c)}>
                  {c}
                </Anchor>
                {c === baseline && (
                  <Badge size="sm" variant="light">
                    с ним сравниваем
                  </Badge>
                )}
              </Group>
              <Text size="xs" c="dimmed" lineClamp={2}>
                {describe(c)}
              </Text>
            </Paper>
          ))}
        </SimpleGrid>
      </Paper>

      {run.status === 'running' && (
        <Paper withBorder p="sm" radius="md">
          <Group justify="space-between" mb={6}>
            <Text size="sm">
              Идёт: готово {done} из {run.trials.length} попыток. Цифры ниже пересчитываются по мере готовности, страница обновляется сама.
            </Text>
            <Group gap={6}>
              {PHASES.slice(0, -1).map((p) => {
                const n = run.trials.filter((t) => t.phase === p).length;
                return n ? (
                  <Badge key={p} color="yellow" variant="light">
                    {PHASE_LABEL[p]}: {n}
                  </Badge>
                ) : null;
              })}
            </Group>
          </Group>
          <Progress value={(done / run.trials.length) * 100} color="yellow" animated />
        </Paper>
      )}

      <Paper withBorder p="md" radius="md" bg="gray.0">
        <Group justify="space-between" align="flex-start" mb="xs">
          <Title order={3}>Итог</Title>
          {run.configs.length > 1 && (
            <Select
              size="xs"
              w={260}
              label="С каким конфигом сравнивать"
              data={run.configs}
              value={baseline}
              onChange={(v) => v && setBaseline(v)}
              allowDeselect={false}
            />
          )}
        </Group>
        {run.configs.some((c) => stats[c]!.n === 0) ? (
          <Text>Пока не у всех конфигов есть готовые попытки. Итог появится, как только они будут.</Text>
        ) : run.configs.length === 1 ? (
          <Text>
            {baseline}: зачтено {stats[baseline]!.passed} из {stats[baseline]!.n} попыток. Сравнивать не с чем — в прогоне один конфиг.
          </Text>
        ) : (
          <Stack gap="sm">
            {others.map((c) => {
              const v = verdictFor(stats[baseline]!, stats[c]!, baseline, c);
              return (
                <Group key={c} wrap="nowrap" align="flex-start">
                  <Badge size="lg" color={v.grade.color} w={230} tt="none" styles={{ root: { height: 'auto', paddingBlock: 4, flexShrink: 0 }, label: { whiteSpace: 'normal', overflow: 'visible' } }}>
                    {c}: {v.grade.label}
                  </Badge>
                  <Text>{v.text}</Text>
                </Group>
              );
            })}
          </Stack>
        )}
        {run.status === 'running' && (
          <Text size="sm" c="orange.8" mt="sm">
            Прогон ещё идёт: готово {done} из {run.trials.length}. Итог может измениться.
          </Text>
        )}
        <Text size="xs" c="dimmed" mt="sm">
          Попыток мало ({run.tasks.length * run.repeats} на конфиг), поэтому разницу в 1 попытку считаем «одинаково»: она
          может быть случайной. Чтобы быть увереннее, добавь повторов.
        </Text>
      </Paper>

      <div>
        <Title order={3} mb={4}>
          Цифры по конфигам
        </Title>
        <Text size="sm" c="dimmed" mb="sm">
          Строки — то, что проверяем у каждой попытки. Цветная плашка — разница с «{baseline}»: зелёная — лучше, красная — хуже. Наведи на
          название строки, чтобы увидеть пояснение.
        </Text>
        <Table withTableBorder withColumnBorders>
          <Table.Thead>
            <Table.Tr>
              <Table.Th w={320}></Table.Th>
              {ordered.map((c) => (
                <Table.Th key={c}>
                  {c}
                  {c === baseline && (
                    <Text span size="xs" c="dimmed">
                      {' '}
                      (с ним сравниваем)
                    </Text>
                  )}
                </Table.Th>
              ))}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {GROUPS.map((g) => [
              <Table.Tr key={g.title}>
                <Table.Td colSpan={ordered.length + 1} bg="gray.1">
                  <Text size="xs" fw={700} c="dimmed" tt="uppercase">
                    {g.title}
                  </Text>
                </Table.Td>
              </Table.Tr>,
              ...g.rows.map((row) => (
                <Table.Tr key={row.label}>
                  <Table.Td>
                    {row.hint ? (
                      <Tooltip label={row.hint} multiline maw={320} position="right">
                        <Text size="sm" fw={row.main ? 700 : 400} style={{ cursor: 'help', textDecoration: 'underline dotted' }} span>
                          {row.label}
                        </Text>
                      </Tooltip>
                    ) : (
                      <Text size="sm">{row.label}</Text>
                    )}
                  </Table.Td>
                  {ordered.map((c) => {
                    const s = stats[c]!;
                    const b = row.num(stats[baseline]!);
                    const v = row.num(s);
                    return (
                      <Table.Td key={c}>
                        <Text span size={row.main ? 'md' : 'sm'} fw={row.main ? 700 : 400} c={s.n === 0 ? 'dimmed' : undefined}>
                          {s.n === 0 ? 'ждём попытки' : row.value(s)}
                        </Text>
                        {c !== baseline && s.n > 0 && stats[baseline]!.n > 0 && b !== null && v !== null && (
                          <Delta value={v - b} digits={row.digits} lowerIsBetter={row.lowerIsBetter} unit={row.unit} />
                        )}
                      </Table.Td>
                    );
                  })}
                </Table.Tr>
              )),
            ])}
          </Table.Tbody>
        </Table>
      </div>

      <div>
        <Title order={3} mb={4}>
          Почему попытки не зачтены
        </Title>
        <Text size="sm" c="dimmed" mb="sm">
          У одной попытки может быть несколько причин сразу, поэтому сумма бывает больше числа незачтённых.
        </Text>
        <SimpleGrid cols={{ base: 1, sm: Math.min(ordered.length, 3) }}>
          {ordered.map((c) => {
            const reasons = reasonsOf(c);
            const failed = run.trials.filter((t) => t.config === c && t.verdict === 'failed').length;
            return (
              <Paper key={c} withBorder p="md" radius="md">
                <Text fw={600} mb="xs">
                  {c}: не зачтено {failed} из {stats[c]!.n}
                </Text>
                {reasons.length === 0 && (
                  <Text size="sm" c="dimmed">
                    {stats[c]!.n === 0 ? 'Пока нет готовых попыток.' : 'Всё зачтено.'}
                  </Text>
                )}
                <Stack gap={6}>
                  {reasons.map(([r, n]) => (
                    <div key={r}>
                      <Group justify="space-between">
                        <Text size="sm">{r}</Text>
                        <Text size="sm" fw={600}>
                          {n}
                        </Text>
                      </Group>
                      <Progress value={(n / Math.max(failed, 1)) * 100} color="red" size="sm" />
                    </div>
                  ))}
                </Stack>
              </Paper>
            );
          })}
        </SimpleGrid>
      </div>

      <div>
        <Group justify="space-between" align="flex-end" mb="xs">
          <div>
            <Title order={3} mb={4}>
              По задачам
            </Title>
            <Group gap="md">
              <Group gap={4}>
                <Box w={12} h={12} bg="green.6" style={{ borderRadius: 6 }} />
                <Text size="xs">зачтена</Text>
              </Group>
              <Group gap={4}>
                <Box w={12} h={12} bg="red.6" style={{ borderRadius: 6 }} />
                <Text size="xs">не зачтена</Text>
              </Group>
              <Group gap={4}>
                <Box w={12} h={12} bg="gray.6" style={{ borderRadius: 6 }} />
                <Text size="xs">ошибка запуска</Text>
              </Group>
              <Group gap={4}>
                <Box w={12} h={12} bg="yellow.3" style={{ borderRadius: 6 }} />
                <Text size="xs">ещё идёт</Text>
              </Group>
              <Text size="xs" c="dimmed">
                Кружок — одна попытка, цифра — номер повтора, «!» — судья не уверен. Клик открывает попытку.
              </Text>
            </Group>
          </div>
          <SegmentedControl
            size="xs"
            value={mode}
            onChange={setMode}
            data={[
              { value: 'all', label: 'Все задачи' },
              { value: 'diff', label: 'Где конфиги разошлись' },
              { value: 'failed', label: 'Есть не зачтённые' },
              { value: 'flags', label: '⚠ Судья не уверен' },
            ]}
          />
        </Group>
        <Table withTableBorder withColumnBorders highlightOnHover>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Задача</Table.Th>
              {ordered.map((c) => (
                <Table.Th key={c}>{c}</Table.Th>
              ))}
              {ordered.length > 1 && <Table.Th>Кто лучше</Table.Th>}
              <Table.Th></Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {visibleTasks.map((task) => {
              const scores = ordered.map((c) => passedOn(task, c));
              const best = Math.max(...scores);
              const winners = ordered.filter((_, i) => scores[i] === best);
              const issue = TASKS.find((t) => t.id === task)?.issue;
              return (
                <Table.Tr key={task}>
                  <Table.Td maw={280}>
                    <Text size="sm" fw={600}>
                      {taskTitle(task)}
                    </Text>
                    <Text size="xs" c="dimmed">
                      <Anchor size="xs" href={`${REPO}/issues/${issue}`} target="_blank">
                        задача #{issue}
                      </Anchor>{' '}
                      ·{' '}
                      <Anchor size="xs" href={`${REPO}/pull/${task}`} target="_blank">
                        эталон PR #{task}
                      </Anchor>
                    </Text>
                  </Table.Td>
                  {ordered.map((c) => {
                    const list = taskTrials(task, c);
                    const ok = list.filter(isDone);
                    const top = new Map<string, number>();
                    for (const t of list.filter((t) => t.verdict === 'failed'))
                      for (const ch of checksOf(t).filter((ch) => !ch.ok)) top.set(ch.short, (top.get(ch.short) ?? 0) + 1);
                    const reason = [...top.entries()].sort((a, b) => b[1] - a[1])[0];
                    return (
                      <Table.Td key={c}>
                        <Group gap={4} mb={2}>
                          {list.map((t) => (
                            <Dot key={keyOf(t)} t={t} onClick={() => openTrial(keyOf(t))} />
                          ))}
                          <Text size="sm" fw={600} ml={4}>
                            {passedOn(task, c)} из {ok.length}
                          </Text>
                        </Group>
                        {reason && (
                          <Text size="xs" c="red.8">
                            {reason[0]}
                            {reason[1] > 1 ? ` ×${reason[1]}` : ''}
                          </Text>
                        )}
                      </Table.Td>
                    );
                  })}
                  {ordered.length > 1 && (
                    <Table.Td>
                      {winners.length === ordered.length ? (
                        <Text size="sm" c="dimmed">
                          одинаково
                        </Text>
                      ) : (
                        <Badge variant="light" color={winners.includes(baseline) ? 'blue' : 'green'} tt="none">
                          {winners.join(', ')}
                        </Badge>
                      )}
                    </Table.Td>
                  )}
                  <Table.Td>
                    <Button size="compact-xs" variant="subtle" onClick={() => compareTask(task)}>
                      Сравнить решения
                    </Button>
                  </Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      </div>
    </Stack>
  );
}


export function TrialVerdict({ trial }: { trial: Trial }) {
  if (trial.verdict === 'error')
    return (
      <Paper withBorder p="md" radius="md" bg="gray.0">
        <Text fw={700}>Ошибка запуска: попытка не дошла до конца и в зачёт не идёт.</Text>
        <Text size="sm">{trial.flags.join(', ')}</Text>
      </Paper>
    );
  const checks = checksOf(trial);
  const fails = checks.filter((c) => !c.ok);
  const passed = fails.length === 0;
  return (
    <Paper withBorder p="md" radius="md" bg={passed ? 'green.0' : 'red.0'}>
      <Text fw={700} size="lg">
        {passed ? 'Зачтена: выполнены все 10 условий.' : `Не зачтена: не выполнено ${fails.length} из ${checks.length} условий.`}
      </Text>
      {!passed && (
        <Text size="sm" mb="sm">
          Причина: {fails.map((f) => f.short).join(', ')}. Подробности — во вкладках ниже.
        </Text>
      )}
      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing={4} verticalSpacing={4} mt={passed ? 'sm' : 0}>
        {checks.map((c) => (
          <Group key={c.id} gap={8} wrap="nowrap">
            <ThemeIcon size={20} radius="xl" color={c.ok ? 'green' : c.unsure ? 'yellow' : 'red'}>
              <Text size="xs" fw={700} c="white">
                {c.ok ? '✓' : c.unsure ? '?' : '✕'}
              </Text>
            </ThemeIcon>
            <Text size="sm" style={{ flex: 1 }}>
              {c.label}
            </Text>
            <Text size="xs" c="dimmed">
              {c.value}
            </Text>
          </Group>
        ))}
      </SimpleGrid>
    </Paper>
  );
}

export function CodeLinks({ run, trial }: { run: Run; trial: Trial }): ReactNode {
  const issue = TASKS.find((t) => t.id === trial.task)?.issue;
  const ref = `evals/${run.id}/${trial.task}/${trial.config}/${trial.repeat}`;
  return (
    <Group gap="xs">
      <Text size="sm" c="dimmed">
        Код:
      </Text>
      <Button size="xs" variant="light" component="a" target="_blank" href={`${REPO}/compare/5e3b916...${ref}`}>
        Изменения агента на GitHub
      </Button>
      <Button size="xs" variant="default" component="a" target="_blank" href={`${REPO}/pull/${trial.task}/files`}>
        Эталон: PR #{trial.task}
      </Button>
      <Button size="xs" variant="default" component="a" target="_blank" href={`${REPO}/issues/${issue}`}>
        Задача #{issue}
      </Button>
      <Button size="xs" variant="subtle" component="a" target="_blank" href={`${REPO}/tree/${ref}`}>
        Весь код после агента
      </Button>
    </Group>
  );
}
