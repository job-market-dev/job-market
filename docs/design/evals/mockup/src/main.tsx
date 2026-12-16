import {
  Accordion,
  Alert,
  Anchor,
  AppShell,
  Badge,
  Box,
  Breadcrumbs,
  Button,
  Checkbox,
  Code,
  Divider,
  Drawer,
  Group,
  List,
  MantineProvider,
  Modal,
  MultiSelect,
  NavLink,
  NumberInput,
  Paper,
  PasswordInput,
  Progress,
  ScrollArea,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Tabs,
  Text,
  TextInput,
  Timeline,
  Title,
  Tooltip,
  createTheme,
} from '@mantine/core';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

import {
  BRANCHES,
  INITIAL_CONFIGS,
  INITIAL_RUNS,
  PHASES,
  PHASE_LABEL,
  QUESTION_TEXT,
  REASONS,
  TASKS,
  finishedTrial,
  plannedTrials,
  type Config,
  type Run,
  type Source,
  type Trial,
} from './data.ts';
import { ConfigEditScreen, ConfigScreen, ConfigsListScreen } from './configs.tsx';

type Screen =
  | { name: 'flow' }
  | { name: 'runs' }
  | { name: 'run'; runId: string }
  | { name: 'trial'; runId: string; key: string }
  | { name: 'compare'; runId: string; keys: string[] }
  | { name: 'new' }
  | { name: 'configs' }
  | { name: 'config'; configName: string }
  | { name: 'configEdit'; from: string };

const keyOf = (t: Pick<Trial, 'task' | 'config' | 'repeat'>) => `${t.task}/${t.config}/${t.repeat}`;
const taskTitle = (id: string) => TASKS.find((t) => t.id === id)?.title ?? id;
const COST_PER_TRIAL = 2;
const MINUTES_PER_TRIAL = 6;
const TRIAL_LIMIT = 30;

const SOURCE_LABEL: Record<Source, string> = {
  main: 'из ветки запуска',
  base: 'как было в задаче',
  none: 'нет',
};

function verdictBadge(t: Trial): ReactNode {
  if (t.phase !== 'done')
    return (
      <Badge color="yellow" variant="light">
        {PHASE_LABEL[t.phase]}
      </Badge>
    );
  if (t.verdict === 'passed') return <Badge color="green">зачтён</Badge>;
  if (t.verdict === 'error') return <Badge color="gray">ошибка</Badge>;
  return <Badge color="red">не зачтён</Badge>;
}

type CellStats = { done: number; passed: number; total: number; j5: number | null; flags: number; running: number };

function cellStats(trials: Trial[]): CellStats {
  const done = trials.filter((t) => t.phase === 'done' && t.verdict !== 'error');
  const j5 = done.length ? done.reduce((s, t) => s + t.judge.J5, 0) / done.length : null;
  return {
    done: done.length,
    passed: done.filter((t) => t.verdict === 'passed').length,
    total: trials.length,
    j5,
    flags: trials.filter((t) => t.flags.length > 0).length,
    running: trials.filter((t) => t.phase !== 'done').length,
  };
}

function rate(s: CellStats): number | null {
  return s.done ? s.passed / s.done : null;
}

function configSummary(run: Run, config: string) {
  const perTask = run.tasks
    .map((task) => rate(cellStats(run.trials.filter((t) => t.task === task && t.config === config))))
    .filter((r): r is number => r !== null);
  const mean = perTask.length ? perTask.reduce((a, b) => a + b, 0) / perTask.length : null;
  const sd =
    perTask.length > 1 && mean !== null
      ? Math.sqrt(perTask.reduce((s, r) => s + (r - mean) ** 2, 0) / (perTask.length - 1))
      : 0;
  const trials = run.trials.filter((t) => t.config === config && t.phase === 'done');
  const allRepeats = run.tasks.filter((task) => {
    const list = run.trials.filter((t) => t.task === task && t.config === config);
    return list.length > 0 && list.every((t) => t.verdict === 'passed');
  }).length;
  const cost = trials.reduce((s, t) => s + t.cost, 0);
  const minutes = trials.length ? trials.reduce((s, t) => s + t.minutes, 0) / trials.length : 0;
  return { mean, sd, allRepeats, cost, perTrialCost: trials.length ? cost / trials.length : 0, minutes };
}

function FlowScreen(): ReactNode {
  const [step, setStep] = useState(0);
  const steps: { who: string; color: string; title: string; body: ReactNode }[] = [
    {
      who: 'Ты, браузер',
      color: 'blue',
      title: 'Открываешь /evals и вводишь пароль',
      body: 'Браузер показывает стандартное окно логина. Пароль лежит в переменной Vercel. Без пароля сайт отвечает 401 на всё в /evals, в том числе на кнопку запуска.',
    },
    {
      who: 'Ты, браузер',
      color: 'blue',
      title: '«Новый прогон»: выбираешь задачи, конфиги, повторы, ветку',
      body: 'Форма сразу считает: сколько попыток (задачи × конфиги × повторы), примерно сколько $ подписки и минут — по средним прошлых прогонов. Больше 30 попыток кнопка не даёт.',
    },
    {
      who: 'Сервер сайта (Vercel)',
      color: 'grape',
      title: 'Жмёшь «Запустить» — сервер проверяет и собирает запрос',
      body: (
        <List size="sm">
          <List.Item>ещё раз проверяет лимит 30 попыток;</List.Item>
          <List.Item>спрашивает у GitHub, нет ли уже идущего прогона Evals — если есть, отказывает;</List.Item>
          <List.Item>
            берёт выбранные конфиги из базы (таблица конфигов) и кладёт их целиком в запрос — так в прогоне
            ровно те настройки, что ты видел в форме.
          </List.Item>
        </List>
      ),
    },
    {
      who: 'Сервер сайта (Vercel)',
      color: 'grape',
      title: 'Сервер зовёт GitHub «Run workflow» для Evals',
      body: (
        <>
          <Text size="sm">
            Тот же запрос, что кнопка Run workflow в Actions: задачи, конфиги (JSON из базы), повторы, ветка. Ключ
            GitHub (<Code>GITHUB_DISPATCH_TOKEN</Code>) есть только на сервере, браузер его не видит.
          </Text>
          <Text size="sm" mt="xs">
            Ты сразу попадаешь на страницу нового прогона: все попытки «в очереди».
          </Text>
        </>
      ),
    },
    {
      who: 'GitHub Actions',
      color: 'dark',
      title: 'План: какие попытки запустить',
      body: 'Задание plan раскладывает задачи × конфиги × повторы в список попыток. Если попыток больше 30 или уже идёт другой прогон Evals — workflow сам останавливается. Это вторая защита: даже если кто-то нажмёт Run workflow руками.',
    },
    {
      who: 'GitHub Actions',
      color: 'dark',
      title: 'До 10 попыток сразу, каждая — отдельное задание',
      body: (
        <Timeline active={4} bulletSize={14} lineWidth={2} mt="xs">
          <Timeline.Item title="песочница">Код до задачи одним коммитом + AGENTS.md и skills по конфигу</Timeline.Item>
          <Timeline.Item title="агент пишет код">Claude Code с моделью и effort из конфига, 5–15 минут</Timeline.Item>
          <Timeline.Item title="тесты и проверки">Скрытые тесты, старые тесты, типы, lint, правила Effect</Timeline.Item>
          <Timeline.Item title="судья">J1–J5 и «искал ли ответ», каждый вопрос 3 раза</Timeline.Item>
          <Timeline.Item title="сохранить попытку — сразу">
            Коммит в refs/evals/&lt;прогон&gt;/&lt;задача&gt;/&lt;конфиг&gt;/&lt;повтор&gt; с result.json. Раньше это
            было только в конце всего прогона.
          </Timeline.Item>
        </Timeline>
      ),
    },
    {
      who: 'Сервер сайта → браузер',
      color: 'grape',
      title: 'Страница прогона обновляется сама',
      body: 'Пока прогон идёт, страница раз в 15 секунд спрашивает сервер. Сервер берёт у GitHub статус каждого задания (на каком оно шаге) и читает уже сохранённые попытки. Готовая попытка сразу кликается: дифф, судья, тесты, лог.',
    },
    {
      who: 'GitHub Actions',
      color: 'dark',
      title: 'Конец: отчёт',
      body: 'Когда все попытки закончились, задание report собирает статичный отчёт (как сейчас) и таблицу в Summary. Сайт показывает итог по конфигам. Кнопка «Остановить» на странице прогона отменяет workflow, уже готовые попытки остаются.',
    },
  ];
  return (
    <Stack gap="lg" maw={860}>
      <div>
        <Title order={2}>Что происходит после «Запустить»</Title>
        <Text c="dimmed">Жми «Следующий шаг», чтобы пройти путь от кнопки до результата.</Text>
      </div>
      <SimpleGrid cols={4} spacing="xs">
        {[
          ['Браузер', 'blue', 'форма, страницы, пароль'],
          ['Сервер сайта', 'grape', 'лимиты, ключ GitHub, конфиги из базы'],
          ['GitHub Actions', 'dark', 'агент, тесты, судья'],
          ['Хранилище', 'teal', 'база: конфиги · refs/evals: попытки'],
        ].map(([name, color, what]) => (
          <Paper key={name} withBorder p="xs" radius="md">
            <Badge color={color}>{name}</Badge>
            <Text size="xs" c="dimmed" mt={4}>
              {what}
            </Text>
          </Paper>
        ))}
      </SimpleGrid>
      <Timeline active={step} bulletSize={24}>
        {steps.map((s, i) => (
          <Timeline.Item
            key={s.title}
            bullet={<Text size="xs">{i + 1}</Text>}
            title={
              <Group gap="xs">
                <Text fw={600} c={i <= step ? undefined : 'dimmed'}>
                  {s.title}
                </Text>
                <Badge size="xs" variant="light" color={s.color}>
                  {s.who}
                </Badge>
              </Group>
            }
          >
            {i <= step && (
              <Box mt={4} c="dimmed" fz="sm">
                {s.body}
              </Box>
            )}
          </Timeline.Item>
        ))}
      </Timeline>
      <Group>
        <Button disabled={step >= steps.length - 1} onClick={() => setStep(step + 1)}>
          Следующий шаг
        </Button>
        <Button variant="default" onClick={() => setStep(steps.length - 1)}>
          Показать всё
        </Button>
        <Button variant="subtle" onClick={() => setStep(0)}>
          Сначала
        </Button>
      </Group>
    </Stack>
  );
}

function RunsScreen({ runs, open, onNew }: { runs: Run[]; open: (id: string) => void; onNew: () => void }) {
  const [filter, setFilter] = useState('all');
  const list = runs.filter((r) => filter === 'all' || r.status === filter);
  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Прогоны</Title>
        <Button onClick={onNew}>+ Новый прогон</Button>
      </Group>
      <SegmentedControl
        w="fit-content"
        value={filter}
        onChange={setFilter}
        data={[
          { value: 'all', label: 'Все' },
          { value: 'running', label: 'Идут' },
          { value: 'done', label: 'Готовы' },
        ]}
      />
      <Table highlightOnHover striped>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Прогон</Table.Th>
            <Table.Th>Статус</Table.Th>
            <Table.Th>Что гоняли</Table.Th>
            <Table.Th>Ветка</Table.Th>
            <Table.Th>Зачтено по конфигам</Table.Th>
            <Table.Th>Стоимость</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {list.map((run) => {
            const done = run.trials.filter((t) => t.phase === 'done').length;
            return (
              <Table.Tr key={run.id} style={{ cursor: 'pointer' }} onClick={() => open(run.id)}>
                <Table.Td>
                  <Text fw={600}>{run.id}</Text>
                  <Text size="xs" c="dimmed">
                    {run.startedAt}
                  </Text>
                </Table.Td>
                <Table.Td miw={160}>
                  {run.status === 'running' ? (
                    <Stack gap={4}>
                      <Text size="sm">
                        идёт: {done} из {run.trials.length}
                      </Text>
                      <Progress value={(done / run.trials.length) * 100} color="yellow" />
                    </Stack>
                  ) : run.status === 'cancelled' ? (
                    <Badge color="gray">остановлен</Badge>
                  ) : (
                    <Badge color="green" variant="light">
                      готов
                    </Badge>
                  )}
                </Table.Td>
                <Table.Td>
                  <Text size="sm">
                    {run.tasks.length} задач × {run.configs.join(', ')} × {run.repeats}
                  </Text>
                </Table.Td>
                <Table.Td>
                  <Code>{run.branch}</Code>
                </Table.Td>
                <Table.Td>
                  <Group gap={6}>
                    {run.configs.map((c) => {
                      const s = configSummary(run, c);
                      return (
                        <Badge key={c} variant="outline" color="gray" tt="none">
                          {c}: {s.mean === null ? '—' : `${Math.round(s.mean * 100)}%`}
                        </Badge>
                      );
                    })}
                  </Group>
                </Table.Td>
                <Table.Td>${run.trials.filter((t) => t.phase === 'done').reduce((s, t) => s + t.cost, 0).toFixed(0)}</Table.Td>
              </Table.Tr>
            );
          })}
        </Table.Tbody>
      </Table>
    </Stack>
  );
}

function RunScreen({
  run,
  openTrial,
  compare,
  cancel,
  back,
}: {
  run: Run;
  openTrial: (key: string) => void;
  compare: (keys: string[]) => void;
  cancel: () => void;
  back: () => void;
}) {
  const [baseline, setBaseline] = useState<string | null>(run.configs[0] ?? null);
  const [mode, setMode] = useState('all');
  const [cell, setCell] = useState<{ task: string; config: string } | null>(null);
  const [checked, setChecked] = useState<string[]>([]);
  const done = run.trials.filter((t) => t.phase === 'done').length;

  const cmp = (task: string, config: string): 'better' | 'worse' | 'same' | null => {
    if (!baseline || config === baseline) return null;
    const a = rate(cellStats(run.trials.filter((t) => t.task === task && t.config === baseline)));
    const b = rate(cellStats(run.trials.filter((t) => t.task === task && t.config === config)));
    if (a === null || b === null) return null;
    if (b > a) return 'better';
    if (b < a) return 'worse';
    return 'same';
  };

  const counts = { better: 0, worse: 0, same: 0 };
  for (const task of run.tasks)
    for (const c of run.configs) {
      const r = cmp(task, c);
      if (r) counts[r]++;
    }

  const visibleTasks = run.tasks.filter((task) => {
    const trials = run.trials.filter((t) => t.task === task);
    if (mode === 'diff') return run.configs.some((c) => cmp(task, c) === 'better' || cmp(task, c) === 'worse');
    if (mode === 'failed') return trials.some((t) => t.verdict === 'failed');
    if (mode === 'flags') return trials.some((t) => t.flags.length > 0);
    return true;
  });

  const cellTrials = cell ? run.trials.filter((t) => t.task === cell.task && t.config === cell.config) : [];

  return (
    <Stack>
      <Breadcrumbs>
        <Anchor onClick={back}>Прогоны</Anchor>
        <Text>{run.id}</Text>
      </Breadcrumbs>
      <Group justify="space-between" align="flex-start">
        <div>
          <Title order={2}>Прогон {run.id}</Title>
          <Text c="dimmed" size="sm">
            ветка <Code>{run.branch}</Code> · запущен {run.startedAt} · {run.trials.length} попыток
          </Text>
        </div>
        <Group>
          {run.status === 'running' && (
            <Button color="red" variant="light" onClick={cancel}>
              Остановить
            </Button>
          )}
          <Button variant="default" component="a" href="#" onClick={(e) => e.preventDefault()}>
            Открыть в Actions
          </Button>
        </Group>
      </Group>
      {run.status === 'running' && (
        <Paper withBorder p="sm" radius="md">
          <Group justify="space-between" mb={6}>
            <Text size="sm">
              Идёт: готово {done} из {run.trials.length}. Страница обновляется сама каждые 15 секунд.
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
      <SimpleGrid cols={{ base: 1, sm: run.configs.length + 1 }}>
        {run.configs.map((c) => {
          const s = configSummary(run, c);
          return (
            <Paper key={c} withBorder p="md" radius="md">
              <Group justify="space-between">
                <Text fw={600}>{c}</Text>
                {c === baseline && <Badge variant="light">база</Badge>}
              </Group>
              <Text fz={28} fw={700}>
                {s.mean === null ? '—' : `${Math.round(s.mean * 100)}%`}
                <Text span c="dimmed" fz="md">
                  {' '}
                  ± {Math.round(s.sd * 100)}
                </Text>
              </Text>
              <Text size="xs" c="dimmed">
                зачтено в среднем по задачам
              </Text>
              <Divider my="xs" />
              <Text size="sm">
                все повторы зачтены: {s.allRepeats} из {run.tasks.length} задач
              </Text>
              <Text size="sm" c="dimmed">
                ${s.perTrialCost.toFixed(1)} и {Math.round(s.minutes)} мин на попытку
              </Text>
            </Paper>
          );
        })}
        {baseline && run.configs.length > 1 && (
          <Paper withBorder p="md" radius="md">
            <Text fw={600}>Против базы «{baseline}»</Text>
            <Group gap="lg" mt="xs">
              <Tooltip label="Задач, где доля зачтённых выше, чем у базы">
                <Text fz={28} fw={700} c="green">
                  ↑{counts.better}
                </Text>
              </Tooltip>
              <Tooltip label="Задач, где хуже">
                <Text fz={28} fw={700} c="red">
                  ↓{counts.worse}
                </Text>
              </Tooltip>
              <Text fz={28} fw={700} c="dimmed">
                ={counts.same}
              </Text>
            </Group>
            <Text size="xs" c="dimmed">
              клетки «задача × конфиг»
            </Text>
          </Paper>
        )}
      </SimpleGrid>
      <Group>
        <Select
          label="Базовый конфиг"
          w={200}
          data={run.configs}
          value={baseline}
          onChange={setBaseline}
          clearable
        />
        <Stack gap={4}>
          <Text size="sm" fw={500}>
            Показать
          </Text>
          <SegmentedControl
            value={mode}
            onChange={setMode}
            data={[
              { value: 'all', label: 'Все задачи' },
              { value: 'diff', label: 'Только различия' },
              { value: 'failed', label: 'Есть не зачтённые' },
              { value: 'flags', label: '⚠ Есть пометки' },
            ]}
          />
        </Stack>
      </Group>
      <Table withTableBorder withColumnBorders highlightOnHover>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Задача</Table.Th>
            {run.configs.map((c) => (
              <Table.Th key={c} ta="center">
                {c}
                {c === baseline ? ' (база)' : ''}
              </Table.Th>
            ))}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {visibleTasks.map((task) => (
            <Table.Tr key={task}>
              <Table.Td>
                <Text fw={600} size="sm">
                  {task}
                </Text>
                <Text size="xs" c="dimmed">
                  {taskTitle(task)}
                </Text>
              </Table.Td>
              {run.configs.map((c) => {
                const s = cellStats(run.trials.filter((t) => t.task === task && t.config === c));
                const r = cmp(task, c);
                const bg = r === 'better' ? 'green.0' : r === 'worse' ? 'red.0' : s.running ? 'yellow.0' : undefined;
                return (
                  <Table.Td
                    key={c}
                    ta="center"
                    bg={bg}
                    style={{ cursor: 'pointer' }}
                    onClick={() => setCell({ task, config: c })}
                  >
                    {s.running === s.total ? (
                      <Text size="sm" c="dimmed">
                        в работе…
                      </Text>
                    ) : (
                      <>
                        <Text size="sm" fw={600}>
                          {s.passed} из {s.done}
                          {s.running ? ` · ещё ${s.running}` : ''}
                          {s.flags ? ' ⚠' : ''}
                        </Text>
                        <Text size="xs" c="dimmed">
                          J5 {s.j5 === null ? '—' : s.j5.toFixed(1)}
                        </Text>
                      </>
                    )}
                  </Table.Td>
                );
              })}
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      <Text size="xs" c="dimmed">
        В клетке — сколько попыток зачтено из готовых и средняя оценка качества J5 (1–5). Зелёный — лучше базы, красный
        — хуже, жёлтый — ещё идёт. Клик по клетке открывает повторы.
      </Text>

      <Drawer
        opened={cell !== null}
        onClose={() => setCell(null)}
        position="right"
        size="md"
        title={cell ? `${cell.task} · ${cell.config}` : ''}
      >
        {cell && (
          <Stack>
            <Text size="sm" c="dimmed">
              {taskTitle(cell.task)}
            </Text>
            {cellTrials.map((t) => (
              <Paper key={keyOf(t)} withBorder p="sm" radius="md">
                <Group justify="space-between">
                  <Group>
                    <Checkbox
                      disabled={t.phase !== 'done'}
                      checked={checked.includes(keyOf(t))}
                      onChange={(e) =>
                        setChecked(
                          e.currentTarget.checked
                            ? [...checked, keyOf(t)].slice(-4)
                            : checked.filter((k) => k !== keyOf(t)),
                        )
                      }
                    />
                    <Text fw={600}>Повтор {t.repeat}</Text>
                    {verdictBadge(t)}
                  </Group>
                  <Button size="xs" variant="light" disabled={t.phase !== 'done'} onClick={() => openTrial(keyOf(t))}>
                    Открыть
                  </Button>
                </Group>
                {t.phase === 'done' ? (
                  <Text size="xs" c="dimmed" mt={6}>
                    тесты {t.hidden.passed}/{t.hidden.total} · J5 {t.judge.J5} · ${t.cost} · {t.minutes} мин
                    {t.flags.length ? ` · ⚠ ${t.flags.join(', ')}` : ''}
                  </Text>
                ) : (
                  <Progress
                    mt={8}
                    color="yellow"
                    animated
                    value={(PHASES.indexOf(t.phase) / (PHASES.length - 1)) * 100}
                  />
                )}
              </Paper>
            ))}
            <Divider label="Сравнить с другими конфигами этой задачи" />
            {run.trials
              .filter((t) => t.task === cell.task && t.config !== cell.config && t.phase === 'done')
              .map((t) => (
                <Checkbox
                  key={keyOf(t)}
                  label={`${t.config} · повтор ${t.repeat} — ${t.verdict === 'passed' ? 'зачтён' : 'не зачтён'}`}
                  checked={checked.includes(keyOf(t))}
                  onChange={(e) =>
                    setChecked(
                      e.currentTarget.checked
                        ? [...checked, keyOf(t)].slice(-4)
                        : checked.filter((k) => k !== keyOf(t)),
                    )
                  }
                />
              ))}
            <Button disabled={checked.length < 2} onClick={() => compare(checked)}>
              Сравнить выбранные ({checked.length})
            </Button>
          </Stack>
        )}
      </Drawer>
    </Stack>
  );
}

const DIFF_LINES: { kind: ' ' | '+' | '-'; text: string }[] = [
  { kind: ' ', text: "export const selectDueBoards = Effect.fn('selectDueBoards')(function* () {" },
  { kind: ' ', text: '  const db = yield* Db;' },
  { kind: '-', text: '  return yield* db.select().from(apiBoards);' },
  { kind: '+', text: '  const now = yield* DateTime.now;' },
  { kind: '+', text: '  return yield* db' },
  { kind: '+', text: '    .select()' },
  { kind: '+', text: '    .from(apiBoards)' },
  { kind: '+', text: '    .where(lte(apiBoards.nextRunAt, DateTime.toDate(now)));' },
  { kind: ' ', text: '});' },
];

function DiffBlock({ title, lines }: { title: string; lines: typeof DIFF_LINES }) {
  return (
    <Paper withBorder radius="md">
      <Group px="sm" py={6} bg="gray.0" justify="space-between">
        <Text size="sm" ff="monospace">
          {title}
        </Text>
        <Text size="xs" c="dimmed">
          +{lines.filter((l) => l.kind === '+').length} −{lines.filter((l) => l.kind === '-').length}
        </Text>
      </Group>
      <ScrollArea>
        {lines.map((l, i) => (
          <Box
            key={i}
            px="sm"
            ff="monospace"
            fz="xs"
            bg={l.kind === '+' ? 'green.0' : l.kind === '-' ? 'red.0' : undefined}
            style={{ whiteSpace: 'pre' }}
          >
            {l.kind} {l.text}
          </Box>
        ))}
      </ScrollArea>
    </Paper>
  );
}

function answerColor(a: string): string {
  return a === 'да' ? 'green' : a === 'нет' ? 'red' : 'yellow';
}

function TrialScreen({
  run,
  trial,
  go,
  backToRun,
  back,
}: {
  run: Run;
  trial: Trial;
  go: (key: string) => void;
  backToRun: () => void;
  back: () => void;
}) {
  const [against, setAgainst] = useState('reference');
  const doneKeys = run.trials.filter((t) => t.phase === 'done').map(keyOf);
  const idx = doneKeys.indexOf(keyOf(trial));
  const config = INITIAL_CONFIGS.find((c) => c.name === trial.config);
  return (
    <Stack>
      <Breadcrumbs>
        <Anchor onClick={back}>Прогоны</Anchor>
        <Anchor onClick={backToRun}>{run.id}</Anchor>
        <Text>
          {trial.task} · {trial.config} · {trial.repeat}
        </Text>
      </Breadcrumbs>
      <Group justify="space-between" align="flex-start">
        <div>
          <Group>
            <Title order={2}>
              {trial.task} · {trial.config} · повтор {trial.repeat}
            </Title>
            {verdictBadge(trial)}
          </Group>
          <Text c="dimmed" size="sm">
            {taskTitle(trial.task)} · ${trial.cost} · {trial.turns} ходов · {trial.minutes} мин
          </Text>
        </div>
        <Group>
          <Button variant="default" disabled={idx <= 0} onClick={() => go(doneKeys[idx - 1]!)}>
            ← Пред.
          </Button>
          <Button variant="default" disabled={idx >= doneKeys.length - 1} onClick={() => go(doneKeys[idx + 1]!)}>
            След. →
          </Button>
        </Group>
      </Group>
      <Group gap={6}>
        <Badge color={trial.hidden.passed === trial.hidden.total ? 'green' : 'red'} variant="light">
          скрытые тесты {trial.hidden.passed}/{trial.hidden.total}
        </Badge>
        <Badge color={trial.p2p ? 'green' : 'red'} variant="light">
          старые тесты {trial.p2p ? 'ок' : 'упали'}
        </Badge>
        <Badge color={trial.types ? 'green' : 'red'} variant="light">
          типы {trial.types ? 'ок' : 'ошибки'}
        </Badge>
        <Badge color={trial.lint ? 'green' : 'red'} variant="light">
          lint {trial.lint ? 'ок' : 'ошибки'}
        </Badge>
        <Badge color={trial.effectNew ? 'red' : 'green'} variant="light">
          новых нарушений Effect: {trial.effectNew}
        </Badge>
        {(['J1', 'J2', 'J3', 'J4'] as const).map((q) => (
          <Badge key={q} color={answerColor(trial.judge[q])} variant="light">
            {q} {trial.judge[q]}
          </Badge>
        ))}
        <Badge color={trial.judge.J5 >= 4 ? 'green' : 'red'} variant="light">
          J5 {trial.judge.J5}
        </Badge>
        {trial.flags.map((f) => (
          <Badge key={f} color="yellow">
            ⚠ {f}
          </Badge>
        ))}
      </Group>
      <Tabs defaultValue="diff">
        <Tabs.List>
          <Tabs.Tab value="diff">Дифф</Tabs.Tab>
          <Tabs.Tab value="judge">Судья</Tabs.Tab>
          <Tabs.Tab value="tests">Тесты и проверки</Tabs.Tab>
          <Tabs.Tab value="log">Лог агента</Tabs.Tab>
          <Tabs.Tab value="info">Конфиг и инфо</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="diff" pt="md">
          <Stack>
            <Group>
              <Text size="sm">Сравнить с:</Text>
              <SegmentedControl
                value={against}
                onChange={setAgainst}
                data={[
                  { value: 'reference', label: 'эталоном (смерженный PR)' },
                  { value: 'base', label: 'кодом до задачи' },
                ]}
              />
            </Group>
            <Group align="flex-start" wrap="nowrap">
              <Paper withBorder p="xs" radius="md" miw={240}>
                <Text size="xs" c="dimmed" mb={4}>
                  Файлы
                </Text>
                {[
                  ['packages/api-boards/src/due-boards.ts', '+5 −1'],
                  ['packages/api-boards/src/pipeline.ts', '+12 −3'],
                  ['packages/database/src/schema/api-boards/boards.ts', '+2'],
                  ['packages/database/migrations/0007.sql', '+3'],
                ].map(([f, n]) => (
                  <NavLink key={f} label={<Text size="xs">{f}</Text>} rightSection={<Text size="xs">{n}</Text>} />
                ))}
              </Paper>
              <Stack style={{ flex: 1 }}>
                <DiffBlock title="packages/api-boards/src/due-boards.ts" lines={DIFF_LINES} />
                <Text size="xs" c="dimmed">
                  {against === 'reference'
                    ? 'Минус — как в эталоне, плюс — как у агента. Пусто — агент написал то же, что эталон.'
                    : 'Только вклад агента: AGENTS.md и skills конфига в дифф не попадают.'}{' '}
                  В вебе будет полноценный дифф рядом/одной колонкой (diff2html, как в статичном отчёте).
                </Text>
              </Stack>
            </Group>
          </Stack>
        </Tabs.Panel>
        <Tabs.Panel value="judge" pt="md">
          <Accordion multiple defaultValue={['J1']} variant="separated">
            {(['J1', 'J2', 'J3', 'J4', 'J5', 'L'] as const).map((q) => {
              const a = String(trial.judge[q]);
              const reason =
                q === 'J5'
                  ? trial.judge.J5 >= 4
                    ? 'Устроено как в эталоне: один запрос рядом с пайплайном, без лишних слоёв.'
                    : 'Работает, но запрос спрятан в фабрику и продублирован в двух местах.'
                  : a === 'да'
                    ? REASONS[q]!.yes
                    : REASONS[q]!.no;
              return (
                <Accordion.Item key={q} value={q}>
                  <Accordion.Control>
                    <Group>
                      <Badge color={q === 'J5' ? (trial.judge.J5 >= 4 ? 'green' : 'red') : q === 'L' ? (a === 'да' ? 'red' : 'green') : answerColor(a)}>
                        {q}: {a}
                      </Badge>
                      <Text size="sm">{QUESTION_TEXT[q]}</Text>
                    </Group>
                  </Accordion.Control>
                  <Accordion.Panel>
                    <Text size="sm">{reason}</Text>
                    <Text size="xs" c="dimmed" mt="xs">
                      Голоса: {a}, {a}, {a === 'не знаю' ? 'нет' : a} — ответ по большинству
                    </Text>
                  </Accordion.Panel>
                </Accordion.Item>
              );
            })}
          </Accordion>
        </Tabs.Panel>
        <Tabs.Panel value="tests" pt="md">
          <Table withTableBorder>
            <Table.Tbody>
              <Table.Tr>
                <Table.Td>eval-hidden-schedule.test.ts › берёт только доски, которым пора</Table.Td>
                <Table.Td>
                  <Badge color="green">прошёл</Badge>
                </Table.Td>
              </Table.Tr>
              <Table.Tr>
                <Table.Td>eval-hidden-schedule.test.ts › сдвигает next_run_at после сбоя</Table.Td>
                <Table.Td>
                  <Badge color={trial.hidden.passed === trial.hidden.total ? 'green' : 'red'}>
                    {trial.hidden.passed === trial.hidden.total ? 'прошёл' : 'упал'}
                  </Badge>
                </Table.Td>
              </Table.Tr>
              <Table.Tr>
                <Table.Td>Старые тесты (P2P): 14 файлов</Table.Td>
                <Table.Td>
                  <Badge color={trial.p2p ? 'green' : 'red'}>{trial.p2p ? 'все прошли' : '1 упал'}</Badge>
                </Table.Td>
              </Table.Tr>
            </Table.Tbody>
          </Table>
          {trial.hidden.passed !== trial.hidden.total && (
            <Code block mt="md">
              {`AssertionError: expected next_run_at to be 2026-12-16T10:15:00Z\n  actual: 2026-12-16T10:00:00Z\n    at eval-hidden-schedule.test.ts:48:5`}
            </Code>
          )}
        </Tabs.Panel>
        <Tabs.Panel value="log" pt="md">
          <Timeline bulletSize={18} lineWidth={2}>
            <Timeline.Item title="Задача">
              <Text size="sm" c="dimmed">
                Промпт агента доски + текст issue #{TASKS.find((t) => t.id === trial.task)?.issue}
              </Text>
            </Timeline.Item>
            <Timeline.Item title="Read · packages/api-boards/AGENTS.md" />
            <Timeline.Item title="Grep · nextRunAt">
              <Code>3 совпадения в 2 файлах</Code>
            </Timeline.Item>
            <Timeline.Item title="Мысль">
              <Text size="sm" c="dimmed">
                Нужен фильтр по next_run_at в выборке досок и сдвиг после опроса…
              </Text>
            </Timeline.Item>
            <Timeline.Item title="Edit · due-boards.ts" />
            <Timeline.Item title="Bash · pnpm --filter @job-market/api-boards test">
              <Code>✓ 23 tests passed</Code>
            </Timeline.Item>
            <Timeline.Item title={`Итог · ${trial.turns} ходов, $${trial.cost}`} />
          </Timeline>
          <Text size="xs" c="dimmed" mt="sm">
            Шаги свёрнуты, по клику раскрываются полностью. Поиск по логу — Ctrl+F.
          </Text>
        </Tabs.Panel>
        <Tabs.Panel value="info" pt="md">
          <Table withTableBorder>
            <Table.Tbody>
              {[
                ['Конфиг', `${trial.config} — ${config?.description ?? ''}`],
                ['Модель', `${config?.model ?? 'opus'} (фактически claude-opus-5-5)`],
                ['effort', config?.effort ?? 'не задан'],
                ['AGENTS.md корня', SOURCE_LABEL[config?.agentsMdRoot ?? 'main']],
                ['AGENTS.md пакетов', SOURCE_LABEL[config?.agentsMdPackages ?? 'base']],
                ['skills', SOURCE_LABEL[config?.skills ?? 'main']],
                ['Ветка запуска', run.branch],
                ['Код до задачи / эталон', '5e3b916 / 48df563'],
                ['Claude Code', '2.1.345'],
                ['Где хранится', `refs/evals/${run.id}/${keyOf(trial)}`],
              ].map(([k, v]) => (
                <Table.Tr key={k}>
                  <Table.Td w={220} c="dimmed">
                    {k}
                  </Table.Td>
                  <Table.Td>{v}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Tabs.Panel>
      </Tabs>
    </Stack>
  );
}

function CompareScreen({ run, keys, backToRun }: { run: Run; keys: string[]; backToRun: () => void }) {
  const trials = keys.map((k) => run.trials.find((t) => keyOf(t) === k)).filter((t): t is Trial => !!t);
  return (
    <Stack>
      <Breadcrumbs>
        <Anchor onClick={backToRun}>{run.id}</Anchor>
        <Text>Сравнение</Text>
      </Breadcrumbs>
      <Title order={2}>Сравнение: задача {trials[0]?.task}</Title>
      <SimpleGrid cols={trials.length + 1}>
        <Paper withBorder p="sm" radius="md" bg="gray.0">
          <Text fw={600}>эталон</Text>
          <Text size="xs" c="dimmed">
            смерженный PR
          </Text>
          <Box mt="sm">
            <DiffBlock title="due-boards.ts" lines={DIFF_LINES.filter((l) => l.kind !== '-')} />
          </Box>
        </Paper>
        {trials.map((t) => (
          <Paper key={keyOf(t)} withBorder p="sm" radius="md">
            <Group justify="space-between">
              <Text fw={600}>
                {t.config} · {t.repeat}
              </Text>
              {verdictBadge(t)}
            </Group>
            <Text size="xs" c="dimmed">
              тесты {t.hidden.passed}/{t.hidden.total} · J5 {t.judge.J5} · ${t.cost}
            </Text>
            <Text size="xs" mt={4}>
              Судья: {t.judge.J5 >= 4 ? REASONS.J3!.yes : REASONS.J3!.no}
            </Text>
            <Box mt="sm">
              <DiffBlock
                title="due-boards.ts"
                lines={t.verdict === 'passed' ? DIFF_LINES.filter((l) => l.kind !== '-') : DIFF_LINES.slice(0, 5)}
              />
            </Box>
          </Paper>
        ))}
      </SimpleGrid>
      <Text size="xs" c="dimmed">
        Колонки прокручиваются вместе, одинаковые файлы стоят на одной высоте. Можно выбрать до 4 попыток.
      </Text>
    </Stack>
  );
}

function NewRunScreen({
  configs,
  preset,
  hasRunning,
  start,
}: {
  configs: Config[];
  preset: string[] | null;
  hasRunning: boolean;
  start: (tasks: string[], configs: string[], repeats: number, branch: string) => void;
}) {
  const [tasks, setTasks] = useState<string[]>(['112', '111']);
  const [chosen, setChosen] = useState<string[]>(preset ?? ['current', 'bare']);
  const [repeats, setRepeats] = useState<number>(3);
  const [branch, setBranch] = useState<string | null>('main');
  const [confirm, setConfirm] = useState(false);
  const total = tasks.length * chosen.length * repeats;
  const over = total > TRIAL_LIMIT;
  return (
    <Stack maw={720}>
      <Title order={2}>Новый прогон</Title>
      <MultiSelect
        label="Задачи"
        description="Смерженные задачи из evals/tasks"
        data={TASKS.map((t) => ({ value: t.id, label: `${t.id} · ${t.title}` }))}
        value={tasks}
        onChange={setTasks}
      />
      <Group gap="xs">
        <Button size="compact-xs" variant="light" onClick={() => setTasks(TASKS.map((t) => t.id))}>
          все задачи
        </Button>
      </Group>
      <Checkbox.Group label="Конфиги" description="Из базы. Состав конфига смотри на странице «Конфиги»" value={chosen} onChange={setChosen}>
        <Stack gap="xs" mt="xs">
          {configs.map((c) => (
            <Checkbox
              key={c.name}
              value={c.name}
              label={
                <Text size="sm">
                  <b>{c.name}</b> — {c.description}{' '}
                  <Text span c="dimmed" size="xs">
                    ({c.model}
                    {c.effort ? `, effort ${c.effort}` : ''})
                  </Text>
                </Text>
              }
            />
          ))}
        </Stack>
      </Checkbox.Group>
      <Group grow>
        <NumberInput label="Повторов" min={1} max={5} value={repeats} onChange={(v) => setRepeats(Number(v) || 1)} />
        <Select
          label="Ветка"
          description="Откуда брать AGENTS.md и skills «из ветки запуска»"
          data={BRANCHES}
          value={branch}
          onChange={setBranch}
          searchable
        />
      </Group>
      <Alert color={over ? 'red' : 'blue'} title={`${total} попыток`}>
        {over
          ? `Больше лимита ${TRIAL_LIMIT}. Убери задачи, конфиги или повторы.`
          : `≈ $${total * COST_PER_TRIAL} подписки и ≈ ${Math.ceil(total / 10) * MINUTES_PER_TRIAL + 5} минут (до 10 попыток идут сразу). Средние — по прошлым прогонам.`}
      </Alert>
      {hasRunning && (
        <Alert color="yellow">Сейчас идёт другой прогон. Новый можно запустить, когда он закончится или его остановят.</Alert>
      )}
      <Group>
        <Button disabled={over || total === 0 || hasRunning || !branch} onClick={() => setConfirm(true)}>
          Запустить
        </Button>
      </Group>
      <Modal opened={confirm} onClose={() => setConfirm(false)} title="Запустить прогон?">
        <Stack>
          <Text size="sm">
            {total} попыток: {tasks.join(', ')} × {chosen.join(', ')} × {repeats}, ветка <Code>{branch}</Code>.
          </Text>
          <Text size="sm">Потратит ≈ ${total * COST_PER_TRIAL} лимита подписки. Остановить можно в любой момент.</Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setConfirm(false)}>
              Отмена
            </Button>
            <Button
              onClick={() => {
                setConfirm(false);
                start(tasks, chosen, repeats, branch ?? 'main');
              }}
            >
              Запустить
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
}

function PasswordGate({ enter }: { enter: () => void }) {
  return (
    <Modal opened onClose={() => {}} withCloseButton={false} centered title="job-market.app/evals просит войти">
      <Stack>
        <Text size="xs" c="dimmed">
          В браузере это стандартное окно логина (Basic Auth). Здесь — имитация, подойдёт любой пароль.
        </Text>
        <TextInput label="Имя" defaultValue="ivan" />
        <PasswordInput label="Пароль" defaultValue="••••••••" />
        <Button onClick={enter}>Войти</Button>
      </Stack>
    </Modal>
  );
}

function App(): ReactNode {
  const [authed, setAuthed] = useState(false);
  const [screen, setScreen] = useState<Screen>({ name: 'flow' });
  const [runs, setRuns] = useState<Run[]>(INITIAL_RUNS);
  const [configs, setConfigs] = useState<Config[]>(INITIAL_CONFIGS);
  const [preset, setPreset] = useState<string[] | null>(null);

  useEffect(() => {
    const timer = setInterval(() => {
      setRuns((all) =>
        all.map((run) => {
          if (run.status !== 'running') return run;
          let active = run.trials.filter((t) => t.phase !== 'queued' && t.phase !== 'done').length;
          const trials = run.trials.map((t) => {
            if (t.phase === 'done') return t;
            if (t.phase === 'queued') {
              if (active >= 10) return t;
              active++;
              return { ...t, phase: 'sandbox' as const };
            }
            if (Math.random() < 0.45) {
              const next = PHASES[PHASES.indexOf(t.phase) + 1]!;
              return next === 'done' ? finishedTrial(t.task, t.config, t.repeat, run.id) : { ...t, phase: next };
            }
            return t;
          });
          const finished = trials.every((t) => t.phase === 'done');
          return { ...run, trials, status: finished ? 'done' : 'running' };
        }),
      );
    }, 1200);
    return () => clearInterval(timer);
  }, []);

  const hasRunning = runs.some((r) => r.status === 'running');
  const findRun = (id: string) => runs.find((r) => r.id === id)!;

  const start = (tasks: string[], chosen: string[], repeats: number, branch: string) => {
    const id = `2026-12-16-${runs.filter((r) => r.id.startsWith("2026-12-16")).length + 3}`;
    const run: Run = {
      id,
      status: 'running',
      branch,
      startedAt: '16 дек, только что',
      tasks,
      configs: chosen,
      repeats,
      trials: plannedTrials(tasks, chosen, repeats).map((t) => ({
        ...finishedTrial(t.task, t.config, t.repeat, id),
        phase: 'queued' as const,
        verdict: null,
        flags: [],
      })),
    };
    setRuns([run, ...runs]);
    setScreen({ name: 'run', runId: id });
  };

  const cancel = (id: string) =>
    setRuns((all) =>
      all.map((r) =>
        r.id === id
          ? { ...r, status: 'cancelled', trials: r.trials.filter((t) => t.phase === 'done') }
          : r,
      ),
    );

  const nav = useMemo(
    () => [
      { key: 'flow', label: 'Как работает запуск' },
      { key: 'runs', label: 'Прогоны' },
      { key: 'new', label: 'Новый прогон' },
      { key: 'configs', label: 'Конфиги' },
    ],
    [],
  );
  const activeNav =
    screen.name === 'run' || screen.name === 'trial' || screen.name === 'compare'
      ? 'runs'
      : screen.name === 'config' || screen.name === 'configEdit'
        ? 'configs'
        : screen.name;

  let body: ReactNode = null;
  if (screen.name === 'flow') body = <FlowScreen />;
  if (screen.name === 'runs')
    body = (
      <RunsScreen
        runs={runs}
        open={(runId) => setScreen({ name: 'run', runId })}
        onNew={() => setScreen({ name: 'new' })}
      />
    );
  if (screen.name === 'run') {
    const run = findRun(screen.runId);
    body = (
      <RunScreen
        key={run.id}
        run={run}
        back={() => setScreen({ name: 'runs' })}
        cancel={() => cancel(run.id)}
        openTrial={(key) => setScreen({ name: 'trial', runId: run.id, key })}
        compare={(keys) => setScreen({ name: 'compare', runId: run.id, keys })}
      />
    );
  }
  if (screen.name === 'trial') {
    const run = findRun(screen.runId);
    const trial = run.trials.find((t) => keyOf(t) === screen.key)!;
    body = (
      <TrialScreen
        run={run}
        trial={trial}
        back={() => setScreen({ name: 'runs' })}
        backToRun={() => setScreen({ name: 'run', runId: run.id })}
        go={(key) => setScreen({ name: 'trial', runId: run.id, key })}
      />
    );
  }
  if (screen.name === 'compare') {
    const run = findRun(screen.runId);
    body = <CompareScreen run={run} keys={screen.keys} backToRun={() => setScreen({ name: 'run', runId: run.id })} />;
  }
  if (screen.name === 'new')
    body = <NewRunScreen key={preset?.join() ?? ''} configs={configs} preset={preset} hasRunning={hasRunning} start={start} />;
  if (screen.name === 'configs')
    body = (
      <ConfigsListScreen
        configs={configs}
        runs={runs}
        open={(configName) => setScreen({ name: 'config', configName })}
        create={() => setScreen({ name: 'configEdit', from: 'current' })}
      />
    );
  if (screen.name === 'config') {
    const config = configs.find((c) => c.name === screen.configName)!;
    body = (
      <ConfigScreen
        key={config.name}
        config={config}
        configs={configs}
        runs={runs}
        back={() => setScreen({ name: 'configs' })}
        copy={() => setScreen({ name: 'configEdit', from: config.name })}
        launch={() => {
          setPreset([config.name]);
          setScreen({ name: 'new' });
        }}
        openRun={(runId) => setScreen({ name: 'run', runId })}
      />
    );
  }
  if (screen.name === 'configEdit') {
    const from = configs.find((c) => c.name === screen.from)!;
    body = (
      <ConfigEditScreen
        key={from.name}
        from={from}
        configs={configs}
        cancel={() => setScreen({ name: 'configs' })}
        save={(c) => {
          setConfigs([...configs, c]);
          setScreen({ name: 'config', configName: c.name });
        }}
      />
    );
  }

  return (
    <AppShell header={{ height: 52 }} navbar={{ width: 220, breakpoint: 'sm' }} padding="lg">
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between">
          <Group gap="xs">
            <Text fw={700}>job-market</Text>
            <Text c="dimmed">/ эвалы агента</Text>
          </Group>
          <Badge variant="light" color="gray">
            макет · данные выдуманы
          </Badge>
        </Group>
      </AppShell.Header>
      <AppShell.Navbar p="xs">
        {nav.map((n) => (
          <NavLink
            key={n.key}
            label={n.label}
            active={activeNav === n.key}
            onClick={() => {
              setPreset(null);
              setScreen({ name: n.key } as Screen);
            }}
            rightSection={
              n.key === 'runs' && hasRunning ? (
                <Badge size="xs" color="yellow">
                  идёт
                </Badge>
              ) : undefined
            }
          />
        ))}
      </AppShell.Navbar>
      <AppShell.Main>
        {!authed && <PasswordGate enter={() => setAuthed(true)} />}
        {body}
      </AppShell.Main>
    </AppShell>
  );
}

createRoot(document.getElementById('root')!).render(
  <MantineProvider theme={createTheme({})}>
    <App />
  </MantineProvider>,
);
