import { AgentEvals } from '@job-market/agent-evals/client';
import {
  Anchor,
  Badge,
  Code,
  Group,
  Paper,
  SimpleGrid,
  Spoiler,
  Stack,
  Table,
  TableTbody,
  TableTd,
  TableTh,
  TableThead,
  TableTr,
  Text,
  ThemeIcon,
  Title,
} from '@mantine/core';
import type { ReactNode } from 'react';

const LOG_KIND_LABELS: Readonly<Record<AgentEvals.LogEntry['kind'], string>> = {
  init: 'старт',
  text: 'агент',
  tool: 'инструмент',
  tool_result: 'результат',
  result: 'итог',
};

const LOG_KIND_COLORS: Readonly<Record<AgentEvals.LogEntry['kind'], string>> = {
  init: 'gray',
  text: 'blue',
  tool: 'violet',
  tool_result: 'gray',
  result: 'teal',
};

function ConditionMark({ ok }: Readonly<{ ok: boolean | null }>): ReactNode {
  if (ok === null)
    return (
      <ThemeIcon color="gray" variant="light" radius="xl" size="sm">
        –
      </ThemeIcon>
    );
  return (
    <ThemeIcon color={ok ? 'teal' : 'red'} radius="xl" size="sm">
      {ok ? '✓' : '✗'}
    </ThemeIcon>
  );
}

const CONDITION_COLS = { base: 1, md: 2, lg: 3 };

export function Conditions({
  conditions,
}: Readonly<{ conditions: readonly AgentEvals.Condition[] }>): ReactNode {
  return (
    <SimpleGrid cols={CONDITION_COLS} spacing="xs">
      {conditions.map((condition) => (
        <Group key={condition.label} gap="xs" wrap="nowrap" align="flex-start">
          <ConditionMark ok={condition.ok} />
          <Stack gap={0}>
            <Text size="sm">{condition.label}</Text>
            <Text size="xs" c="dimmed" lineClamp={2}>
              {condition.detail}
            </Text>
          </Stack>
        </Group>
      ))}
    </SimpleGrid>
  );
}

function questionLabel(question: string): string {
  const labels: Readonly<Record<string, string>> = AgentEvals.JUDGE_QUESTIONS;
  return labels[question] ?? question;
}

function answerColor(answer: AgentEvals.JudgeAnswer): string {
  if (answer.unsure) return 'yellow';
  if (answer.question === 'L') return answer.answer === 'нет' ? 'teal' : 'red';
  if (answer.question === 'J5')
    return Number(answer.answer) >= AgentEvals.PASSING_QUALITY ? 'teal' : 'red';
  return answer.answer === 'да' ? 'teal' : 'red';
}

export function JudgePanel({
  judge,
}: Readonly<{ judge: readonly AgentEvals.JudgeAnswer[] | null }>): ReactNode {
  if (judge === null)
    return (
      <Text c="dimmed">Судья не отвечал: попытка не дошла до оценки.</Text>
    );
  return (
    <Table withTableBorder verticalSpacing="sm">
      <TableThead>
        <TableTr>
          <TableTh>Вопрос</TableTh>
          <TableTh>Ответ</TableTh>
          <TableTh>Почему</TableTh>
          <TableTh>Голоса</TableTh>
        </TableTr>
      </TableThead>
      <TableTbody>
        {judge.map((answer) => (
          <TableTr key={answer.question}>
            <TableTd>
              <Text fw={600}>{answer.question}</Text>
              <Text size="sm" c="dimmed">
                {questionLabel(answer.question)}
              </Text>
            </TableTd>
            <TableTd>
              <Badge color={answerColor(answer)} variant="light" tt="none">
                {answer.answer}
                {answer.unsure ? ' ⚠' : ''}
              </Badge>
            </TableTd>
            <TableTd>
              <Text size="sm">{answer.reason}</Text>
            </TableTd>
            <TableTd>
              <Text size="sm" c="dimmed">
                {answer.votes.map((vote) => vote.answer).join(' · ') || '—'}
              </Text>
            </TableTd>
          </TableTr>
        ))}
      </TableTbody>
    </Table>
  );
}

function LongText({ text }: Readonly<{ text: string }>): ReactNode {
  return (
    <Spoiler maxHeight={240} showLabel="Показать целиком" hideLabel="Свернуть">
      <Code block>{text === '' ? '(пусто)' : text}</Code>
    </Spoiler>
  );
}

export function ChecksPanel({
  result,
  outputs,
}: Readonly<{
  result: AgentEvals.TrialResult | null;
  outputs: AgentEvals.TrialOutputs | null;
}>): ReactNode {
  const findings = result?.checks?.effect_patterns_new_findings ?? [];
  return (
    <Stack gap="lg">
      {findings.length === 0 ? null : (
        <Stack gap="xs">
          <Title order={4}>Новые нарушения ast-grep</Title>
          {findings.map((finding) => (
            <Text
              key={`${finding.file}:${finding.line}:${finding.rule}`}
              size="sm"
              ff="monospace"
            >
              {finding.file}:{finding.line} — {finding.rule}
            </Text>
          ))}
        </Stack>
      )}
      {result === null || result.flags.length === 0 ? null : (
        <Group gap="xs">
          {result.flags.map((flag) => (
            <Badge key={flag} color="yellow" variant="light" tt="none">
              {flag}
            </Badge>
          ))}
        </Group>
      )}
      <Stack gap="xs">
        <Title order={4}>Вывод тестов</Title>
        <LongText text={outputs?.tests ?? ''} />
      </Stack>
      <Stack gap="xs">
        <Title order={4}>Типы, линтер, ast-grep</Title>
        <LongText text={outputs?.checks ?? ''} />
      </Stack>
    </Stack>
  );
}

export function LogPanel({
  log,
  prompt,
}: Readonly<{
  log: readonly AgentEvals.LogEntry[];
  prompt: string | null;
}>): ReactNode {
  const entries = log.map((entry, position) =>
    Object.assign({ position }, entry),
  );
  return (
    <Stack gap="sm">
      {prompt === null ? null : (
        <Paper withBorder p="sm">
          <Stack gap="xs">
            <Badge color="orange" variant="light">
              промпт агента
            </Badge>
            <LongText text={prompt} />
          </Stack>
        </Paper>
      )}
      {log.length === 0 ? <Text c="dimmed">Лога нет.</Text> : null}
      {entries.map((entry) => (
        <Paper key={entry.position} withBorder p="sm">
          <Stack gap="xs">
            <Group gap="xs">
              <Badge color={LOG_KIND_COLORS[entry.kind]} variant="light">
                {LOG_KIND_LABELS[entry.kind]}
              </Badge>
              <Text size="sm" fw={600}>
                {entry.title}
              </Text>
            </Group>
            {entry.kind === 'text' ? (
              <Text size="sm">{entry.text}</Text>
            ) : (
              <LongText text={entry.text} />
            )}
          </Stack>
        </Paper>
      ))}
    </Stack>
  );
}

export function TaskPanel({
  issue,
  instruction,
}: Readonly<{ issue: number; instruction: string }>): ReactNode {
  return (
    <Stack gap="sm">
      <Anchor
        href={`https://github.com/job-market-dev/job-market/issues/${issue}`}
        target="_blank"
      >
        Issue #{issue} на GitHub
      </Anchor>
      <Code block>{instruction}</Code>
    </Stack>
  );
}

export function ConfigPanel({
  config,
}: Readonly<{ config: AgentEvals.ConfigSnapshot }>): ReactNode {
  return (
    <Stack gap="sm">
      <Text>
        Копия конфига <b>{config.name}</b> на момент запуска.{' '}
        <Anchor href={`/evals/configs/${config.name}`}>Конфиг сейчас</Anchor>
      </Text>
      {config.description === '' ? null : (
        <Text c="dimmed">{config.description}</Text>
      )}
      <Code block>{AgentEvals.settingsText(config.settings)}</Code>
    </Stack>
  );
}
