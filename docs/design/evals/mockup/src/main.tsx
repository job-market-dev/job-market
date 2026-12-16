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
import { CodeLinks, RunScreen, TrialVerdict, checksOf, keyOf, taskTitle } from './results.tsx';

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

function passedCount(run: Run, config: string): string {
  const done = run.trials.filter((t) => t.config === config && t.phase === 'done' && t.verdict !== 'error');
  return `${done.filter((t) => t.verdict === 'passed').length} из ${done.length}`;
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
            <Table.Th>Зачтено попыток</Table.Th>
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
                      return (
                        <Badge key={c} variant="outline" color="gray" tt="none">
                          {c}: {passedCount(run, c)}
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

function DiffBlock({ title, lines, wrap = false, mark }: { title: string; lines: typeof DIFF_LINES; wrap?: boolean; mark?: Set<string> }) {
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
            fz={wrap ? 'sm' : 'xs'}
            bg={l.kind === '+' ? 'green.0' : l.kind === '-' ? 'red.0' : undefined}
            style={{
              whiteSpace: wrap ? 'pre-wrap' : 'pre',
              display: wrap ? 'flex' : undefined,
              boxShadow: mark && l.kind !== ' ' && !mark.has(l.text) ? 'inset 4px 0 0 var(--mantine-color-orange-6)' : undefined,
            }}
          >
            {wrap ? (
              <>
                <span style={{ flex: '0 0 1.5em', userSelect: 'none' }}>{l.kind}</span>
                <span style={{ flex: 1, minWidth: 0 }}>{l.text}</span>
              </>
            ) : (
              `${l.kind} ${l.text}`
            )}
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
          {trial.task} · {trial.config} · повтор {trial.repeat}
        </Text>
      </Breadcrumbs>
      <Group justify="space-between" align="flex-start">
        <div>
          <Group>
            <Title order={2}>{taskTitle(trial.task)}</Title>
            {verdictBadge(trial)}
          </Group>
          <Text c="dimmed" size="sm">
            конфиг {trial.config} · повтор {trial.repeat} из {run.repeats} · ${trial.cost} · {trial.turns} ходов · {trial.minutes} мин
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
      <TrialVerdict trial={trial} />
      <CodeLinks run={run} trial={trial} />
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

const RETRY_LINES: typeof DIFF_LINES = [
  ...DIFF_LINES.slice(0, -1),
  { kind: '+', text: "  ).pipe(Effect.retry(Schedule.exponential('1 second')));" },
  DIFF_LINES[DIFF_LINES.length - 1]!,
];

const NO_FILTER_LINES: typeof DIFF_LINES = [
  ...DIFF_LINES.slice(0, 3),
  { kind: '+', text: '  return yield* db.select().from(apiBoards).limit(100);' },
  DIFF_LINES[DIFF_LINES.length - 1]!,
];

const PIPELINE_LINES: typeof DIFF_LINES = [
  { kind: ' ', text: "export const runBoardPipeline = Effect.fn('runBoardPipeline')(function* () {" },
  { kind: ' ', text: '  const boards = yield* selectDueBoards();' },
  { kind: '+', text: '  const now = yield* DateTime.now;' },
  { kind: ' ', text: '  for (const board of boards) {' },
  { kind: ' ', text: '    yield* fetchBoard(board);' },
  { kind: '+', text: '    yield* markBoardPolled(board.id, DateTime.add(now, { minutes: board.intervalMinutes }));' },
  { kind: ' ', text: '  }' },
  { kind: ' ', text: '});' },
];

type Solution = { key: string; name: string; trial: Trial | null; files: Record<string, typeof DIFF_LINES> };

function solutionOf(t: Trial | null): Solution {
  if (!t)
    return {
      key: 'ref',
      name: 'Эталон (смерженный PR)',
      trial: null,
      files: { 'due-boards.ts': DIFF_LINES, 'pipeline.ts': PIPELINE_LINES },
    };
  const fails = checksOf(t).filter((c) => !c.ok).map((c) => c.id);
  const due = fails.includes('hidden') ? NO_FILTER_LINES : fails.includes('J2') ? RETRY_LINES : DIFF_LINES;
  const files: Record<string, typeof DIFF_LINES> = { 'due-boards.ts': due };
  if (!fails.includes('J1')) files['pipeline.ts'] = PIPELINE_LINES;
  return { key: keyOf(t), name: `${t.config} · повтор ${t.repeat}`, trial: t, files };
}

function SolutionColumn({ s, other, file }: { s: Solution; other: Solution; file: string }) {
  const lines = s.files[file];
  const mark = new Set((other.files[file] ?? []).map((l) => l.text));
  return (
    <Paper withBorder p="md" radius="md" bg={s.trial ? undefined : 'gray.0'}>
      <Group justify="space-between" mb={4} wrap="nowrap">
        <Text fw={700}>{s.name}</Text>
        {s.trial ? verdictBadge(s.trial) : <Badge color="gray">эталон</Badge>}
      </Group>
      <Text size="sm" mb="sm" c={s.trial && s.trial.verdict !== 'passed' ? 'red.8' : 'dimmed'}>
        {!s.trial
          ? 'Так задачу решил человек. С ним сравнивает судья.'
          : s.trial.verdict === 'passed'
            ? 'Все условия выполнены.'
            : `Причина: ${checksOf(s.trial).filter((c) => !c.ok).map((c) => c.short).join(', ')}.`}
      </Text>
      {lines ? (
        <DiffBlock title={file} lines={lines} wrap mark={mark} />
      ) : (
        <Paper withBorder p="md" radius="md">
          <Text size="sm" c="dimmed">
            Этот файл решение не меняло.
          </Text>
        </Paper>
      )}
    </Paper>
  );
}

function CompareScreen({ run, keys, backToRun }: { run: Run; keys: string[]; backToRun: () => void }) {
  const trials = keys.map((k) => run.trials.find((t) => keyOf(t) === k)).filter((t): t is Trial => !!t);
  const solutions = [solutionOf(null), ...trials.map(solutionOf)];
  const firstFailed = trials.find((t) => t.verdict === 'failed') ?? trials[0];
  const [left, setLeft] = useState('ref');
  const [right, setRight] = useState(firstFailed ? keyOf(firstFailed) : 'ref');
  const l = solutions.find((x) => x.key === left)!;
  const r = solutions.find((x) => x.key === right)!;
  const files = [...new Set([...Object.keys(l.files), ...Object.keys(r.files)])];
  const [file, setFile] = useState(files[0]!);
  const shownFile = files.includes(file) ? file : files[0]!;
  return (
    <Stack>
      <Breadcrumbs>
        <Anchor onClick={backToRun}>{run.id}</Anchor>
        <Text>Сравнение решений</Text>
      </Breadcrumbs>
      <div>
        <Title order={2}>Сравнение решений</Title>
        <Text c="dimmed">{taskTitle(trials[0]?.task ?? '')}</Text>
      </div>
      <Text size="sm">
        Выбери, что поставить слева и что справа. Обычно слева эталон, справа попытка, которую разбираешь. У каждого решения
        показано, что оно поменяло в коде: зелёным добавленные строки, красным удалённые.
      </Text>
      <Table withTableBorder highlightOnHover>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Решение</Table.Th>
            <Table.Th w={130}>Итог</Table.Th>
            <Table.Th>Почему</Table.Th>
            <Table.Th>Тесты</Table.Th>
            <Table.Th>J5</Table.Th>
            <Table.Th>Цена</Table.Th>
            <Table.Th ta="center">Слева</Table.Th>
            <Table.Th ta="center">Справа</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {solutions.map((s) => (
            <Table.Tr key={s.key} bg={s.key === left || s.key === right ? 'blue.0' : undefined}>
              <Table.Td fw={600}>{s.name}</Table.Td>
              <Table.Td style={{ whiteSpace: 'nowrap' }}>{s.trial ? verdictBadge(s.trial) : '—'}</Table.Td>
              <Table.Td>
                <Text size="xs">
                  {s.trial && s.trial.verdict === 'failed'
                    ? checksOf(s.trial).filter((c) => !c.ok).map((c) => c.short).join(', ')
                    : ''}
                </Text>
              </Table.Td>
              <Table.Td>{s.trial ? `${s.trial.hidden.passed} из ${s.trial.hidden.total}` : ''}</Table.Td>
              <Table.Td>{s.trial ? s.trial.judge.J5 : ''}</Table.Td>
              <Table.Td>{s.trial ? `$${s.trial.cost}` : ''}</Table.Td>
              <Table.Td ta="center">
                <Checkbox radius="xl" checked={left === s.key} onChange={() => setLeft(s.key)} aria-label="Слева" style={{ display: 'inline-block' }} />
              </Table.Td>
              <Table.Td ta="center">
                <Checkbox radius="xl" checked={right === s.key} onChange={() => setRight(s.key)} aria-label="Справа" style={{ display: 'inline-block' }} />
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      <Group>
        <Text size="sm">Файл:</Text>
        <SegmentedControl value={shownFile} onChange={setFile} data={files} />
        <Group gap={6}>
          <Box w={4} h={18} bg="orange.6" />
          <Text size="sm" c="dimmed">
            строки, которые есть только в одном из двух решений, — главное, на что смотреть
          </Text>
        </Group>
      </Group>
      <SimpleGrid cols={{ base: 1, md: 2 }}>
        <SolutionColumn s={l} other={r} file={shownFile} />
        <SolutionColumn s={r} other={l} file={shownFile} />
      </SimpleGrid>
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
        configs={configs}
        openConfig={(configName) => setScreen({ name: 'config', configName })}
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
