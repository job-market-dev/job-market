import {
  Anchor,
  Badge,
  Box,
  Breadcrumbs,
  Button,
  Card,
  Chip,
  Code,
  Group,
  NumberInput,
  Paper,
  Radio,
  ScrollArea,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Table,
  Tabs,
  Text,
  TextInput,
  Textarea,
  ThemeIcon,
  Title,
  Tooltip,
} from '@mantine/core';
import { useState, type ReactNode } from 'react';

import { ALL_TOOLS, DEFAULT_PROMPT, TASKS, type Config, type Run, type Source } from './data.ts';

const SOURCE_TEXT: Record<Source, { label: string; hint: string }> = {
  main: {
    label: 'Из ветки запуска',
    hint: 'Файл из ветки, которую выберешь при запуске. Так проверяется новая версия: закоммить в ветку и запусти с ней.',
  },
  base: {
    label: 'Как было в задаче',
    hint: 'Файл на момент, когда агент доски делал эту задачу. Честное «как было тогда».',
  },
  none: { label: 'Нет', hint: 'Файла в рабочей копии не будет вообще.' },
};

const MODELS = [
  { value: 'opus', label: 'Opus', hint: 'сильнее, дороже' },
  { value: 'sonnet', label: 'Sonnet', hint: 'баланс' },
  { value: 'haiku', label: 'Haiku', hint: 'быстро, дёшево' },
];

const EFFORTS = [
  { value: 'default', label: 'по умолчанию' },
  { value: 'low', label: 'low' },
  { value: 'medium', label: 'medium' },
  { value: 'high', label: 'high' },
  { value: 'max', label: 'max' },
];

const SAMPLE_ISSUE = TASKS[0]!;
const SAMPLE_INSTRUCTION = `## Задача\n\nОпрашивать доску не каждые 15 минут, а когда подошло её время: next_run_at <= now.\n\n## Критерии готовности\n\n- крон берёт только доски, у которых next_run_at в прошлом;\n- после опроса next_run_at = now + interval_minutes;\n- …`;

function resultsOf(runs: Run[], name: string) {
  return runs
    .filter((r) => r.configs.includes(name))
    .map((r) => {
      const trials = r.trials.filter((t) => t.config === name && t.phase === 'done' && t.verdict !== 'error');
      const passed = trials.filter((t) => t.verdict === 'passed').length;
      return { run: r, passed, total: trials.length, rate: trials.length ? passed / trials.length : null };
    });
}

function promptLines(prompt: string): ReactNode {
  return prompt.split(/(\{\{\w+\}\})/).map((part, i) =>
    /^\{\{\w+\}\}$/.test(part) ? (
      <Text key={i} span c="blue" fw={600}>
        {part}
      </Text>
    ) : (
      part
    ),
  );
}

function lineDiff(a: string, b: string): { kind: ' ' | '+' | '-'; text: string }[] {
  const x = a.split('\n');
  const y = b.split('\n');
  const out: { kind: ' ' | '+' | '-'; text: string }[] = [];
  let i = 0;
  let j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) {
      out.push({ kind: ' ', text: x[i]! });
      i++;
      j++;
    } else if (j < y.length && !x.slice(i).includes(y[j]!)) {
      out.push({ kind: '+', text: y[j]! });
      j++;
    } else {
      out.push({ kind: '-', text: x[i]! });
      i++;
    }
  }
  return out;
}

function PromptDiff({ from, to }: { from: string; to: string }) {
  const lines = lineDiff(from, to);
  if (lines.every((l) => l.kind === ' '))
    return (
      <Text size="sm" c="dimmed">
        Промпт не отличается.
      </Text>
    );
  return (
    <Paper withBorder radius="md">
      <ScrollArea.Autosize mah={360}>
        {lines.map((l, i) => (
          <Box
            key={i}
            px="sm"
            ff="monospace"
            fz="xs"
            bg={l.kind === '+' ? 'green.0' : l.kind === '-' ? 'red.0' : undefined}
            c={l.kind === ' ' ? 'dimmed' : undefined}
            style={{ whiteSpace: 'pre-wrap' }}
          >
            {l.kind} {l.text}
          </Box>
        ))}
      </ScrollArea.Autosize>
    </Paper>
  );
}

function ConfigBadges({ c }: { c: Config }) {
  return (
    <Group gap={6}>
      <Badge variant="light">{c.model}</Badge>
      {c.effort && (
        <Badge variant="light" color="grape">
          effort {c.effort}
        </Badge>
      )}
      <Badge variant="light" color={c.agentsMdRoot === 'none' ? 'gray' : 'teal'}>
        AGENTS.md: {SOURCE_TEXT[c.agentsMdRoot].label.toLowerCase()}
      </Badge>
      <Badge variant="light" color={c.skills === 'none' ? 'gray' : 'teal'}>
        skills: {SOURCE_TEXT[c.skills].label.toLowerCase()}
      </Badge>
      {c.prompt !== DEFAULT_PROMPT && (
        <Badge variant="light" color="orange">
          свой промпт
        </Badge>
      )}
    </Group>
  );
}

export function ConfigsListScreen({
  configs,
  runs,
  open,
  create,
}: {
  configs: Config[];
  runs: Run[];
  open: (name: string) => void;
  create: () => void;
}) {
  return (
    <Stack>
      <Group justify="space-between" align="flex-start">
        <div>
          <Title order={2}>Конфиги</Title>
          <Text size="sm" c="dimmed" maw={640}>
            Конфиг — всё, с чем агент получает задачу: модель, правила проекта, инструменты и промпт. Хранится в базе и
            после создания не меняется — правка делается копией. Так любой старый прогон показывает ровно те настройки,
            с которыми шёл.
          </Text>
        </div>
        <Button onClick={create}>+ Новый конфиг</Button>
      </Group>
      <SimpleGrid cols={{ base: 1, sm: 2 }}>
        {configs.map((c) => {
          const last = resultsOf(runs, c.name)[0];
          return (
            <Card
              key={c.name}
              withBorder
              radius="md"
              padding="lg"
              style={{ cursor: 'pointer' }}
              onClick={() => open(c.name)}
            >
              <Group justify="space-between" align="flex-start">
                <div>
                  <Text fw={700} size="lg">
                    {c.name}
                  </Text>
                  <Text size="xs" c="dimmed">
                    создан {c.createdAt}
                    {c.basedOn ? ` · копия ${c.basedOn}` : ''}
                  </Text>
                </div>
                {last?.rate != null && (
                  <Tooltip label={`последний прогон ${last.run.id}`}>
                    <Stack gap={0} align="flex-end">
                      <Text fw={700} size="xl">
                        {Math.round(last.rate * 100)}%
                      </Text>
                      <Text size="xs" c="dimmed">
                        зачтено
                      </Text>
                    </Stack>
                  </Tooltip>
                )}
              </Group>
              <Text size="sm" mt="sm" lineClamp={2}>
                {c.description}
              </Text>
              <Box mt="md">
                <ConfigBadges c={c} />
              </Box>
            </Card>
          );
        })}
      </SimpleGrid>
    </Stack>
  );
}

function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <Paper withBorder radius="md" p="lg">
      <Group justify="space-between" mb="sm">
        <Text fw={700}>{title}</Text>
        {action}
      </Group>
      {children}
    </Paper>
  );
}

function SourceRow({ title, source }: { title: string; source: Source }) {
  return (
    <Group justify="space-between" align="flex-start" wrap="nowrap">
      <div>
        <Text size="sm" fw={500}>
          {title}
        </Text>
        <Text size="xs" c="dimmed">
          {SOURCE_TEXT[source].hint}
        </Text>
      </div>
      <Badge variant="light" color={source === 'none' ? 'gray' : 'teal'} style={{ flexShrink: 0 }}>
        {SOURCE_TEXT[source].label}
      </Badge>
    </Group>
  );
}

export function ConfigScreen({
  config,
  configs,
  runs,
  back,
  copy,
  launch,
  openRun,
}: {
  config: Config;
  configs: Config[];
  runs: Run[];
  back: () => void;
  copy: () => void;
  launch: () => void;
  openRun: (id: string) => void;
}) {
  const parent = configs.find((c) => c.name === config.basedOn);
  const history = resultsOf(runs, config.name);
  return (
    <Stack maw={980}>
      <Breadcrumbs>
        <Anchor onClick={back}>Конфиги</Anchor>
        <Text>{config.name}</Text>
      </Breadcrumbs>
      <Group justify="space-between" align="flex-start">
        <Stack gap={4}>
          <Title order={2}>{config.name}</Title>
          <Text size="sm" c="dimmed">
            создан {config.createdAt}
            {parent ? ` · копия ` : ''}
            {parent && <Anchor size="sm">{parent.name}</Anchor>}
          </Text>
        </Stack>
        <Group>
          <Button variant="default" onClick={copy}>
            Копировать и изменить
          </Button>
          <Button onClick={launch}>Запустить с ним</Button>
        </Group>
      </Group>
      <Text maw={760}>{config.description}</Text>
      <ConfigBadges c={config} />

      <Tabs defaultValue="setup" mt="sm">
        <Tabs.List>
          <Tabs.Tab value="setup">Настройки</Tabs.Tab>
          <Tabs.Tab value="prompt">Промпт</Tabs.Tab>
          {parent && <Tabs.Tab value="diff">Отличия от {parent.name}</Tabs.Tab>}
          <Tabs.Tab value="runs">Прогоны ({history.length})</Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="setup" pt="md">
          <SimpleGrid cols={{ base: 1, md: 2 }}>
            <Section title="Модель">
              <Stack gap="xs">
                <Group justify="space-between">
                  <Text size="sm">Модель</Text>
                  <Badge>{config.model}</Badge>
                </Group>
                <Group justify="space-between">
                  <Text size="sm">Сколько думать (effort)</Text>
                  <Badge color="grape" variant="light">
                    {config.effort ?? 'по умолчанию'}
                  </Badge>
                </Group>
                <Group justify="space-between">
                  <Text size="sm">Время на задачу</Text>
                  <Badge variant="light" color="gray">
                    до {config.maxMinutes} мин
                  </Badge>
                </Group>
              </Stack>
            </Section>
            <Section title="Правила проекта">
              <Stack gap="sm">
                <SourceRow title="AGENTS.md в корне" source={config.agentsMdRoot} />
                <SourceRow title="AGENTS.md пакетов" source={config.agentsMdPackages} />
                <SourceRow title=".claude/skills" source={config.skills} />
              </Stack>
            </Section>
            <Section title={`Инструменты агента (${config.tools.length})`}>
              <Group gap={6}>
                {config.tools.map((t) => (
                  <Badge key={t} variant="outline" color="gray" tt="none">
                    {t}
                  </Badge>
                ))}
              </Group>
              <Text size="xs" c="dimmed" mt="sm">
                Интернет открыт, кроме репозитория job-market и поиска GitHub — их закрывает песочница всегда.
              </Text>
            </Section>
            <Section title="Промпт">
              <Text size="sm" lineClamp={4} c="dimmed" style={{ whiteSpace: 'pre-wrap' }}>
                {config.prompt}
              </Text>
              <Text size="xs" mt="xs">
                {config.prompt === DEFAULT_PROMPT ? 'Стандартный промпт агента доски.' : 'Изменён — см. вкладку «Промпт».'}
              </Text>
            </Section>
          </SimpleGrid>
        </Tabs.Panel>

        <Tabs.Panel value="prompt" pt="md">
          <Stack>
            <Text size="sm" c="dimmed">
              Это текст, который получает агент. Вместо <Code>{'{{issue}}'}</Code> подставляется номер issue, вместо{' '}
              <Code>{'{{instruction}}'}</Code> — текст задачи.
            </Text>
            <Paper withBorder radius="md" p="md">
              <Text ff="monospace" fz="sm" style={{ whiteSpace: 'pre-wrap' }}>
                {promptLines(config.prompt)}
              </Text>
            </Paper>
          </Stack>
        </Tabs.Panel>

        {parent && (
          <Tabs.Panel value="diff" pt="md">
            <Stack>
              <Table withTableBorder>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Что</Table.Th>
                    <Table.Th>{parent.name}</Table.Th>
                    <Table.Th>{config.name}</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {(
                    [
                      ['Модель', parent.model, config.model],
                      ['effort', parent.effort ?? 'по умолчанию', config.effort ?? 'по умолчанию'],
                      ['Время на задачу', `${parent.maxMinutes} мин`, `${config.maxMinutes} мин`],
                      ['AGENTS.md в корне', SOURCE_TEXT[parent.agentsMdRoot].label, SOURCE_TEXT[config.agentsMdRoot].label],
                      [
                        'AGENTS.md пакетов',
                        SOURCE_TEXT[parent.agentsMdPackages].label,
                        SOURCE_TEXT[config.agentsMdPackages].label,
                      ],
                      ['skills', SOURCE_TEXT[parent.skills].label, SOURCE_TEXT[config.skills].label],
                      ['Инструменты', String(parent.tools.length), String(config.tools.length)],
                    ] as const
                  )
                    .filter(([, a, b]) => a !== b)
                    .map(([k, a, b]) => (
                      <Table.Tr key={k}>
                        <Table.Td>{k}</Table.Td>
                        <Table.Td bg="red.0">{a}</Table.Td>
                        <Table.Td bg="green.0">{b}</Table.Td>
                      </Table.Tr>
                    ))}
                </Table.Tbody>
              </Table>
              <Text fw={600}>Промпт</Text>
              <PromptDiff from={parent.prompt} to={config.prompt} />
            </Stack>
          </Tabs.Panel>
        )}

        <Tabs.Panel value="runs" pt="md">
          {history.length === 0 ? (
            <Text c="dimmed">С этим конфигом ещё не запускали.</Text>
          ) : (
            <Stack gap="xs">
              {history.map((h) => (
                <Paper
                  key={h.run.id}
                  withBorder
                  p="sm"
                  radius="md"
                  style={{ cursor: 'pointer' }}
                  onClick={() => openRun(h.run.id)}
                >
                  <Group justify="space-between">
                    <div>
                      <Text fw={600}>{h.run.id}</Text>
                      <Text size="xs" c="dimmed">
                        {h.run.startedAt} · ветка {h.run.branch} · {h.run.tasks.length} задач × {h.run.repeats}
                      </Text>
                    </div>
                    <Text fw={700}>
                      {h.rate === null ? '—' : `${Math.round(h.rate * 100)}%`}{' '}
                      <Text span size="xs" c="dimmed" fw={400}>
                        {h.passed} из {h.total}
                      </Text>
                    </Text>
                  </Group>
                </Paper>
              ))}
            </Stack>
          )}
        </Tabs.Panel>
      </Tabs>
    </Stack>
  );
}

function SourcePicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Source;
  onChange: (v: Source) => void;
}) {
  return (
    <Radio.Group label={label} value={value} onChange={(v) => onChange(v as Source)}>
      <SimpleGrid cols={3} mt="xs">
        {(['main', 'base', 'none'] as const).map((s) => (
          <Radio.Card key={s} value={s} radius="md" p="sm">
            <Group wrap="nowrap" align="flex-start" gap="xs">
              <Radio.Indicator />
              <div>
                <Text size="sm" fw={600}>
                  {SOURCE_TEXT[s].label}
                </Text>
                <Text size="xs" c="dimmed">
                  {SOURCE_TEXT[s].hint}
                </Text>
              </div>
            </Group>
          </Radio.Card>
        ))}
      </SimpleGrid>
    </Radio.Group>
  );
}

export function ConfigEditScreen({
  from,
  configs,
  cancel,
  save,
}: {
  from: Config;
  configs: Config[];
  cancel: () => void;
  save: (c: Config) => void;
}) {
  const [c, setC] = useState<Config>({
    ...from,
    name: `${from.name}-2`,
    description: '',
    basedOn: from.name,
    createdAt: 'только что',
  });
  const [promptView, setPromptView] = useState('edit');
  const set = <K extends keyof Config>(k: K, v: Config[K]) => setC({ ...c, [k]: v });
  const nameTaken = configs.some((x) => x.name === c.name);
  const nameBad = !/^[a-z0-9][a-z0-9-]*$/.test(c.name);
  const missing = ['{{instruction}}', '{{issue}}'].filter((p) => !c.prompt.includes(p));
  const changes = [
    c.model !== from.model && `модель ${from.model} → ${c.model}`,
    c.effort !== from.effort && `effort ${from.effort ?? 'по умолч.'} → ${c.effort ?? 'по умолч.'}`,
    c.maxMinutes !== from.maxMinutes && `время ${from.maxMinutes} → ${c.maxMinutes} мин`,
    c.agentsMdRoot !== from.agentsMdRoot && `AGENTS.md корня: ${SOURCE_TEXT[c.agentsMdRoot].label.toLowerCase()}`,
    c.agentsMdPackages !== from.agentsMdPackages &&
      `AGENTS.md пакетов: ${SOURCE_TEXT[c.agentsMdPackages].label.toLowerCase()}`,
    c.skills !== from.skills && `skills: ${SOURCE_TEXT[c.skills].label.toLowerCase()}`,
    c.tools.join() !== from.tools.join() && 'инструменты',
    c.prompt !== from.prompt && 'промпт',
  ].filter((x): x is string => !!x);
  const canSave = !nameTaken && !nameBad && missing.length === 0 && changes.length > 0 && c.description.trim() !== '';

  return (
    <Stack maw={980} pb={90}>
      <Breadcrumbs>
        <Anchor onClick={cancel}>Конфиги</Anchor>
        <Text>Новый конфиг</Text>
      </Breadcrumbs>
      <div>
        <Title order={2}>Новый конфиг</Title>
        <Text size="sm" c="dimmed">
          Копия «{from.name}». Поменяй, что хочешь проверить. Остальное останется как в «{from.name}».
        </Text>
      </div>

      <Section title="1. Название и зачем он">
        <Stack>
          <TextInput
            label="Имя"
            description="Латиница, цифры и дефис. Видно в таблицах прогонов"
            value={c.name}
            onChange={(e) => set('name', e.currentTarget.value)}
            error={nameTaken ? 'Такое имя уже есть' : nameBad ? 'Только a–z, 0–9 и дефис' : undefined}
            maw={360}
          />
          <Textarea
            label="Описание"
            description="Что проверяем и что будем делать с результатом. Можно подробно"
            placeholder="Например: проверяем, хватит ли Sonnet с effort high для задач доски. Если доля зачтённых не ниже current минус 10 п.п. — переводим агента на Sonnet."
            autosize
            minRows={3}
            maxRows={12}
            value={c.description}
            onChange={(e) => set('description', e.currentTarget.value)}
          />
        </Stack>
      </Section>

      <Section title="2. Модель">
        <Stack>
          <Radio.Group label="Модель" value={c.model} onChange={(v) => set('model', v)}>
            <SimpleGrid cols={3} mt="xs">
              {MODELS.map((m) => (
                <Radio.Card key={m.value} value={m.value} radius="md" p="sm">
                  <Group wrap="nowrap" gap="xs">
                    <Radio.Indicator />
                    <div>
                      <Text fw={600} size="sm">
                        {m.label}
                      </Text>
                      <Text size="xs" c="dimmed">
                        {m.hint}
                      </Text>
                    </div>
                  </Group>
                </Radio.Card>
              ))}
            </SimpleGrid>
          </Radio.Group>
          <Stack gap={4}>
            <Text size="sm" fw={500}>
              Сколько думать (effort)
            </Text>
            <SegmentedControl
              w="fit-content"
              data={EFFORTS}
              value={c.effort ?? 'default'}
              onChange={(v) => set('effort', v === 'default' ? null : v)}
            />
          </Stack>
          <NumberInput
            label="Время на задачу, минут"
            description="Дольше — попытка останавливается и считается не зачтённой"
            min={10}
            max={120}
            step={5}
            value={c.maxMinutes}
            onChange={(v) => set('maxMinutes', Number(v) || 45)}
            maw={240}
          />
        </Stack>
      </Section>

      <Section title="3. Правила проекта">
        <Stack>
          <SourcePicker label="AGENTS.md в корне" value={c.agentsMdRoot} onChange={(v) => set('agentsMdRoot', v)} />
          <SourcePicker
            label="AGENTS.md пакетов"
            value={c.agentsMdPackages}
            onChange={(v) => set('agentsMdPackages', v)}
          />
          <SourcePicker label=".claude/skills" value={c.skills} onChange={(v) => set('skills', v)} />
        </Stack>
      </Section>

      <Section title="4. Инструменты агента">
        <Chip.Group multiple value={c.tools} onChange={(v) => set('tools', v)}>
          <Group gap={6}>
            {ALL_TOOLS.map((t) => (
              <Chip key={t} value={t} size="xs">
                {t}
              </Chip>
            ))}
          </Group>
        </Chip.Group>
        <Text size="xs" c="dimmed" mt="sm">
          Репозиторий job-market и поиск GitHub закрыты песочницей при любом наборе — подсмотреть ответ нельзя.
        </Text>
      </Section>

      <Section
        title="5. Промпт"
        action={
          <Group gap="xs">
            <SegmentedControl
              size="xs"
              value={promptView}
              onChange={setPromptView}
              data={[
                { value: 'edit', label: 'Редактор' },
                { value: 'preview', label: 'Как увидит агент' },
                { value: 'diff', label: `Отличия от ${from.name}` },
              ]}
            />
            <Button size="xs" variant="subtle" onClick={() => set('prompt', DEFAULT_PROMPT)}>
              Сбросить к стандартному
            </Button>
          </Group>
        }
      >
        {promptView === 'edit' && (
          <Stack gap="xs">
            <Group gap="xs">
              <Text size="xs" c="dimmed">
                Вставить:
              </Text>
              {['{{issue}}', '{{instruction}}'].map((p) => (
                <Button key={p} size="compact-xs" variant="light" onClick={() => set('prompt', `${c.prompt}${p}`)}>
                  {p}
                </Button>
              ))}
              <Text size="xs" c="dimmed">
                — номер issue и текст задачи. Оба обязательны.
              </Text>
            </Group>
            <Textarea
              autosize
              minRows={14}
              maxRows={30}
              value={c.prompt}
              onChange={(e) => set('prompt', e.currentTarget.value)}
              styles={{ input: { fontFamily: 'var(--mantine-font-family-monospace)', fontSize: 'var(--mantine-font-size-sm)' } }}
              error={missing.length ? `Нет ${missing.join(' и ')}` : undefined}
            />
          </Stack>
        )}
        {promptView === 'preview' && (
          <Stack gap="xs">
            <Text size="xs" c="dimmed">
              На примере задачи {SAMPLE_ISSUE.id} «{SAMPLE_ISSUE.title}»
            </Text>
            <Paper withBorder p="md" radius="md" bg="gray.0">
              <Text ff="monospace" fz="sm" style={{ whiteSpace: 'pre-wrap' }}>
                {c.prompt.replaceAll('{{issue}}', String(SAMPLE_ISSUE.issue)).replaceAll('{{instruction}}', SAMPLE_INSTRUCTION)}
              </Text>
            </Paper>
          </Stack>
        )}
        {promptView === 'diff' && <PromptDiff from={from.prompt} to={c.prompt} />}
      </Section>

      <Paper
        withBorder
        shadow="md"
        p="md"
        radius="md"
        pos="fixed"
        bottom={16}
        style={{ left: 'calc(220px + var(--mantine-spacing-lg))', right: 'var(--mantine-spacing-lg)', zIndex: 10 }}
      >
        <Group justify="space-between">
          <Group gap="xs">
            <ThemeIcon variant="light" size="sm">
              ✎
            </ThemeIcon>
            <Text size="sm">
              {changes.length ? `Отличается от «${from.name}»: ${changes.join(', ')}` : `Пока ничем не отличается от «${from.name}»`}
            </Text>
          </Group>
          <Group>
            <Button variant="default" onClick={cancel}>
              Отмена
            </Button>
            <Tooltip
              label={
                !c.description.trim() ? 'Напиши описание' : changes.length === 0 ? 'Поменяй хотя бы одну настройку' : ''
              }
              disabled={canSave || nameTaken || nameBad || missing.length > 0}
            >
              <Button disabled={!canSave} onClick={() => save(c)}>
                Сохранить в базу
              </Button>
            </Tooltip>
          </Group>
        </Group>
      </Paper>
    </Stack>
  );
}
