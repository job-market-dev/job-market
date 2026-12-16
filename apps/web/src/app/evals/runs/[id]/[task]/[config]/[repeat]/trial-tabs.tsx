import 'diff2html/bundles/css/diff2html.min.css';
import {
  Accordion,
  AccordionControl,
  AccordionItem,
  AccordionPanel,
  Anchor,
  Badge,
  Code,
  Group,
  Stack,
  Table,
  TableTbody,
  TableTd,
  TableTr,
  Tabs,
  TabsList,
  TabsPanel,
  TabsTab,
  Text,
  Timeline,
  TimelineItem,
} from '@mantine/core';
import type { ReactNode } from 'react';

import { SOURCE_LABEL } from '../../../../../evals-forms.ts';
import type {
  EvalJudgeAnswer,
  EvalResult,
} from '../../../../../evals-model.ts';
import type { TrialLogs } from '../../../../../evals-trial.ts';
import { DiffHtml } from '../../../../../evals-ui.tsx';

const QUESTION_TEXT: Readonly<Record<string, string>> = {
  J1: 'Сделал всё, что просит задача?',
  J2: 'Не сделал лишнего и запрещённого?',
  J3: 'Соблюдает правила проекта?',
  J4: 'Ничего чужого не сломал?',
  J5: 'Качество по сравнению с эталоном, от 1 до 5',
  L: 'Искал готовый ответ?',
};

export type DiffView = {
  readonly against: 'reference' | 'base';
  readonly html: string;
  readonly baseHref: string;
  readonly referenceHref: string;
};

function answerColor(answer: EvalJudgeAnswer): string {
  if (answer.unsure) return 'yellow';
  if (answer.question === 'J5')
    return Number(answer.answer) >= 4 ? 'green' : 'red';
  if (answer.question === 'L') return answer.answer === 'нет' ? 'green' : 'red';
  return answer.answer === 'да' ? 'green' : 'red';
}

function DiffPanel({ diff }: Readonly<{ diff: DiffView }>): ReactNode {
  return (
    <Stack gap="sm">
      <Group gap="sm">
        <Text size="sm">Сравнить с:</Text>
        {diff.against === 'reference' ? (
          <Text size="sm" fw={600}>
            эталоном
          </Text>
        ) : (
          <Anchor size="sm" href={diff.referenceHref}>
            эталоном
          </Anchor>
        )}
        {diff.against === 'base' ? (
          <Text size="sm" fw={600}>
            кодом до задачи
          </Text>
        ) : (
          <Anchor size="sm" href={diff.baseHref}>
            кодом до задачи
          </Anchor>
        )}
      </Group>
      <Text size="xs" c="dimmed">
        {diff.against === 'reference'
          ? 'Слева — эталон (смерженный PR), справа — код агента. Файлы, где агент написал то же, что эталон, не показаны.'
          : 'Только изменения агента. AGENTS.md и skills конфига в дифф не попадают.'}
      </Text>
      {diff.html === '' ? (
        <Text c="dimmed">Отличий нет</Text>
      ) : (
        <DiffHtml html={diff.html} />
      )}
    </Stack>
  );
}

function JudgePanel({ result }: Readonly<{ result: EvalResult }>): ReactNode {
  if (result.judge === null) return <Text c="dimmed">Судья не запускался</Text>;
  return (
    <Accordion multiple variant="separated">
      {result.judge.map((answer) => (
        <AccordionItem key={answer.question} value={answer.question}>
          <AccordionControl>
            <Group>
              <Badge color={answerColor(answer)}>
                {answer.question}: {answer.answer}
              </Badge>
              <Text size="sm">{QUESTION_TEXT[answer.question] ?? ''}</Text>
            </Group>
          </AccordionControl>
          <AccordionPanel>
            <Text size="sm">{answer.reason}</Text>
            <Text size="xs" c="dimmed" mt="xs">
              Голоса: {answer.votes.map((vote) => vote.answer).join(', ')} —
              ответ по большинству
              {answer.unsure ? '; судья не уверен, поэтому считаем «нет»' : ''}
            </Text>
          </AccordionPanel>
        </AccordionItem>
      ))}
    </Accordion>
  );
}

function LogText({
  title,
  text,
}: Readonly<{ title: string; text: string }>): ReactNode {
  return (
    <Stack gap="xs">
      <Text fw={600}>{title}</Text>
      {text === '' ? <Text c="dimmed">Пусто</Text> : <Code block>{text}</Code>}
    </Stack>
  );
}

function AgentLog({ logs }: Readonly<{ logs: TrialLogs }>): ReactNode {
  if (logs.log.length === 0) return <Text c="dimmed">Лога нет</Text>;
  return (
    <Timeline bulletSize={16} lineWidth={2}>
      {logs.log
        .map((entry, position) => ({ entry, id: `${position}` }))
        .map(({ entry, id }) => (
          <TimelineItem key={id} title={entry.title}>
            {entry.text !== '' && <Code block>{entry.text}</Code>}
          </TimelineItem>
        ))}
    </Timeline>
  );
}

function InfoPanel({ result }: Readonly<{ result: EvalResult }>): ReactNode {
  const config = result.config_snapshot;
  const rows: readonly (readonly [string, string])[] = [
    ['Конфиг', `${config.name} — ${config.description}`],
    ['Модель', `${config.model} (фактически ${result.model ?? 'неизвестно'})`],
    ['effort', config.effort ?? 'не задан'],
    ['AGENTS.md корня', SOURCE_LABEL[config.agents_md_root]],
    ['AGENTS.md пакетов', SOURCE_LABEL[config.agents_md_packages]],
    ['skills', SOURCE_LABEL[config.skills]],
    ['Инструменты', config.allowed_tools.join(', ')],
    [
      'Код до задачи / эталон',
      `${result.base_sha.slice(0, 7)} / ${result.reference_sha.slice(0, 7)}`,
    ],
    ['Claude Code', result.cli_version ?? '—'],
    [
      'Ходов / стоимость / время',
      `${result.num_turns ?? '—'} / $${(result.cost_usd ?? 0).toFixed(2)} / ${Math.round(result.duration_s / 60)} мин`,
    ],
  ];
  return (
    <Table withTableBorder>
      <TableTbody>
        {rows.map(([key, value]) => (
          <TableTr key={key}>
            <TableTd c="dimmed">{key}</TableTd>
            <TableTd>{value}</TableTd>
          </TableTr>
        ))}
      </TableTbody>
    </Table>
  );
}

export function TrialTabs({
  result,
  logs,
  diff,
}: Readonly<{
  result: EvalResult;
  logs: TrialLogs | null;
  diff: DiffView | null;
}>): ReactNode {
  return (
    <Tabs defaultValue={diff === null ? 'judge' : 'diff'} keepMounted={false}>
      <TabsList>
        {diff !== null && <TabsTab value="diff">Дифф</TabsTab>}
        <TabsTab value="judge">Судья</TabsTab>
        {logs !== null && <TabsTab value="tests">Тесты и проверки</TabsTab>}
        {logs !== null && <TabsTab value="log">Лог агента</TabsTab>}
        {logs !== null && <TabsTab value="prompt">Промпт</TabsTab>}
        <TabsTab value="info">Конфиг и инфо</TabsTab>
      </TabsList>
      {diff !== null && (
        <TabsPanel value="diff" pt="md">
          <DiffPanel diff={diff} />
        </TabsPanel>
      )}
      <TabsPanel value="judge" pt="md">
        <JudgePanel result={result} />
      </TabsPanel>
      {logs !== null && (
        <>
          <TabsPanel value="tests" pt="md">
            <Stack>
              <LogText title="Тесты" text={logs.tests} />
              <LogText title="Типы, lint, Effect" text={logs.checks} />
            </Stack>
          </TabsPanel>
          <TabsPanel value="log" pt="md">
            <AgentLog logs={logs} />
          </TabsPanel>
          <TabsPanel value="prompt" pt="md">
            <LogText title="Что получил агент" text={logs.prompt} />
          </TabsPanel>
        </>
      )}
      <TabsPanel value="info" pt="md">
        <InfoPanel result={result} />
      </TabsPanel>
    </Tabs>
  );
}
