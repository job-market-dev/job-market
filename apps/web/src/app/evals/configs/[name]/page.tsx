import {
  Anchor,
  Badge,
  Box,
  Breadcrumbs,
  Button,
  Code,
  Group,
  Paper,
  SimpleGrid,
  Stack,
  Table,
  TableTbody,
  TableTd,
  TableTh,
  TableThead,
  TableTr,
  Tabs,
  TabsList,
  TabsPanel,
  TabsTab,
  Text,
  Title,
} from '@mantine/core';
import { diffLines } from 'diff';
import { Effect } from 'effect';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import { EvalConfigs, type EvalConfig } from '../../evals-configs.ts';
import { SOURCE_LABEL } from '../../evals-forms.ts';
import { runEvals } from '../../evals-runtime.ts';
import { LoadError, formatDate } from '../../evals-ui.tsx';
import { ConfigBadges } from '../config-badges.tsx';

export const dynamic = 'force-dynamic';

type ConfigPageProps = Readonly<{ params: Promise<{ name: string }> }>;

const loadConfigWithParent = Effect.fn('loadConfigWithParent')(function* (
  name: string,
) {
  const evalConfigs = yield* EvalConfigs;
  const config = yield* evalConfigs.byName(name);
  if (config?.basedOn === undefined || config.basedOn === null)
    return { config, parent: undefined };
  const parent = yield* evalConfigs.byName(config.basedOn);
  return { config, parent };
});

const SETTINGS_COLUMNS = { base: 1, md: 2 };

function settingsOf(
  config: EvalConfig,
): readonly (readonly [string, string])[] {
  return [
    ['Модель', config.model],
    ['Сколько думать (effort)', config.effort ?? 'по умолчанию'],
    ['AGENTS.md в корне', SOURCE_LABEL[config.agentsMdRoot]],
    ['AGENTS.md пакетов', SOURCE_LABEL[config.agentsMdPackages]],
    ['.claude/skills', SOURCE_LABEL[config.skills]],
    ['Инструменты', config.allowedTools.join(', ')],
  ];
}

function Settings({ config }: Readonly<{ config: EvalConfig }>): ReactNode {
  return (
    <SimpleGrid cols={SETTINGS_COLUMNS}>
      <Paper withBorder p="md" radius="md">
        <Text fw={600} mb="sm">
          Модель и правила проекта
        </Text>
        <Stack gap="xs">
          {settingsOf(config)
            .slice(0, -1)
            .map(([key, value]) => (
              <Group key={key} justify="space-between">
                <Text size="sm">{key}</Text>
                <Badge variant="light" tt="none">
                  {value}
                </Badge>
              </Group>
            ))}
        </Stack>
      </Paper>
      <Paper withBorder p="md" radius="md">
        <Text fw={600} mb="sm">
          Инструменты агента ({config.allowedTools.length})
        </Text>
        <Group gap="xs">
          {config.allowedTools.map((tool) => (
            <Badge key={tool} variant="outline" color="gray" tt="none">
              {tool}
            </Badge>
          ))}
        </Group>
        <Text size="xs" c="dimmed" mt="sm">
          Интернет открыт, кроме репозитория job-market и поиска GitHub — их
          песочница закрывает всегда.
        </Text>
      </Paper>
    </SimpleGrid>
  );
}

function PromptDiff({
  from,
  to,
}: Readonly<{ from: string; to: string }>): ReactNode {
  const parts = diffLines(from, to);
  if (parts.every((part) => !part.added && !part.removed))
    return <Text c="dimmed">Промпт не отличается.</Text>;
  return (
    <Box>
      {parts
        .map((part, position) => ({ part, id: `${position}` }))
        .map(({ part, id }) => (
          <Box
            key={id}
            bg={part.added ? 'green.0' : part.removed ? 'red.0' : 'gray.0'}
          >
            <Code block bg="transparent">
              {part.value
                .replace(/\n$/u, '')
                .split('\n')
                .map(
                  (line) =>
                    `${part.added ? '+' : part.removed ? '-' : ' '} ${line}`,
                )
                .join('\n')}
            </Code>
          </Box>
        ))}
    </Box>
  );
}

function ParentDiff({
  config,
  parent,
}: Readonly<{ config: EvalConfig; parent: EvalConfig }>): ReactNode {
  const mine = settingsOf(config);
  const theirs = new Map(settingsOf(parent));
  const changed = mine.filter(([key, value]) => theirs.get(key) !== value);
  return (
    <Stack>
      {changed.length === 0 ? (
        <Text c="dimmed">Настройки те же.</Text>
      ) : (
        <Table withTableBorder>
          <TableThead>
            <TableTr>
              <TableTh>Что</TableTh>
              <TableTh>{parent.name}</TableTh>
              <TableTh>{config.name}</TableTh>
            </TableTr>
          </TableThead>
          <TableTbody>
            {changed.map(([key, value]) => (
              <TableTr key={key}>
                <TableTd>{key}</TableTd>
                <TableTd bg="red.0">{theirs.get(key)}</TableTd>
                <TableTd bg="green.0">{value}</TableTd>
              </TableTr>
            ))}
          </TableTbody>
        </Table>
      )}
      <Text fw={600}>Промпт</Text>
      <PromptDiff from={parent.prompt} to={config.prompt} />
    </Stack>
  );
}

export default async function EvalConfigPage({
  params,
}: ConfigPageProps): Promise<ReactNode> {
  const name = decodeURIComponent((await params).name);
  const result = await runEvals(loadConfigWithParent(name), 'Eval config', {
    name,
  });
  if (result instanceof Error) return <LoadError what="конфиг" />;
  const { config, parent } = result;
  if (config === undefined) notFound();
  return (
    <Stack gap="md" maw="var(--mantine-breakpoint-md)">
      <Breadcrumbs>
        <Anchor href="/evals/configs">Конфиги</Anchor>
        <Text>{config.name}</Text>
      </Breadcrumbs>
      <Group justify="space-between" align="flex-start">
        <Stack gap="xs">
          <Title order={1}>{config.name}</Title>
          <Text size="sm" c="dimmed">
            создан {formatDate(config.createdAt.toISOString())}
            {parent !== undefined && (
              <>
                {' · копия '}
                <Anchor size="sm" href={`/evals/configs/${parent.name}`}>
                  {parent.name}
                </Anchor>
              </>
            )}
          </Text>
        </Stack>
        <Group>
          <Button
            variant="default"
            component="a"
            href={`/evals/configs/new?from=${config.name}`}
          >
            Копировать и изменить
          </Button>
          <Button component="a" href="/evals/new">
            Запустить прогон
          </Button>
        </Group>
      </Group>
      <Text>{config.description}</Text>
      <ConfigBadges config={config} />
      <Tabs defaultValue="setup">
        <TabsList>
          <TabsTab value="setup">Настройки</TabsTab>
          <TabsTab value="prompt">Промпт</TabsTab>
          {parent !== undefined && (
            <TabsTab value="diff">Отличия от {parent.name}</TabsTab>
          )}
        </TabsList>
        <TabsPanel value="setup" pt="md">
          <Settings config={config} />
        </TabsPanel>
        <TabsPanel value="prompt" pt="md">
          <Stack>
            <Text size="sm" c="dimmed">
              Это текст, который получает агент. Вместо{' '}
              <Code>{'{{issue}}'}</Code> подставляется номер issue, вместо{' '}
              <Code>{'{{instruction}}'}</Code> — текст задачи.
            </Text>
            <Code block>{config.prompt}</Code>
          </Stack>
        </TabsPanel>
        {parent !== undefined && (
          <TabsPanel value="diff" pt="md">
            <ParentDiff config={config} parent={parent} />
          </TabsPanel>
        )}
      </Tabs>
    </Stack>
  );
}
