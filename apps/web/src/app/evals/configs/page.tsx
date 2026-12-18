import type { AgentEvals } from '@job-market/agent-evals';
import {
  Anchor,
  Badge,
  Button,
  Card,
  Group,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import type { ReactNode } from 'react';

import { LoadError } from '../evals-errors.tsx';
import { dateTime } from '../evals-format.ts';
import { loadConfigList } from './config-data.ts';
import { serializeConfigParams } from './config-url.ts';

export const dynamic = 'force-dynamic';

const COLS = { base: 1, md: 2, lg: 3 };

const SOURCE_WORDS: Readonly<Record<AgentEvals.LayerSource, string>> = {
  main: 'из main',
  base: 'как в задаче',
  none: 'нет',
};

function ConfigCard({
  config,
}: Readonly<{ config: AgentEvals.StoredConfig }>): ReactNode {
  const { settings } = config;
  return (
    <Card withBorder radius="md" padding="lg">
      <Stack gap="sm" h="100%" justify="space-between">
        <Stack gap="xs">
          <Group justify="space-between">
            <Anchor href={`/evals/configs/${config.name}`} fw={700} size="lg">
              {config.name}
            </Anchor>
            {config.basedOn === null ? null : (
              <Text size="xs" c="dimmed">
                от {config.basedOn}
              </Text>
            )}
          </Group>
          <Text size="sm" lineClamp={4}>
            {config.description === '' ? 'Без описания' : config.description}
          </Text>
          <Group gap="xs">
            <Badge tt="none" variant="light">
              {settings.model}
            </Badge>
            <Badge tt="none" variant="light" color="gray">
              effort {settings.effort ?? 'по умолчанию'}
            </Badge>
            <Badge tt="none" variant="light" color="grape">
              AGENTS.md {SOURCE_WORDS[settings.agents_md_root]}
            </Badge>
            <Badge tt="none" variant="light" color="teal">
              skills {SOURCE_WORDS[settings.skills]}
            </Badge>
            {settings.files.length === 0 ? null : (
              <Badge tt="none" variant="light" color="orange">
                своих файлов: {settings.files.length}
              </Badge>
            )}
          </Group>
        </Stack>
        <Group justify="space-between">
          <Text size="xs" c="dimmed">
            Изменён {dateTime(config.updatedAt)}
          </Text>
          <Group gap="xs">
            <Button
              component="a"
              href={serializeConfigParams('/evals/configs/new', {
                from: config.name,
              })}
              size="xs"
              variant="default"
            >
              Копия
            </Button>
            <Button
              component="a"
              href={`/evals/configs/${config.name}`}
              size="xs"
              variant="light"
            >
              Открыть
            </Button>
          </Group>
        </Group>
      </Stack>
    </Card>
  );
}

export default async function EvalConfigsPage(): Promise<ReactNode> {
  const configs = await loadConfigList();
  if (configs instanceof Error) return <LoadError what="конфиги" />;
  return (
    <Stack gap="lg">
      <Group justify="space-between" align="flex-end">
        <Stack gap="xs">
          <Title order={1}>Конфиги</Title>
          <Text c="dimmed">
            Конфиг — всё, чем один запуск агента отличается от другого: модель,
            промпт, инструменты, AGENTS.md, skills и любые файлы рабочей копии.
            Прогон сохраняет копию конфига, так что правка не меняет прошлые
            результаты.
          </Text>
        </Stack>
        <Button component="a" href="/evals/configs/new">
          Новый конфиг
        </Button>
      </Group>
      <SimpleGrid cols={COLS}>
        {configs.map((config) => (
          <ConfigCard key={config.name} config={config} />
        ))}
      </SimpleGrid>
    </Stack>
  );
}
