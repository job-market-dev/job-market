import {
  Anchor,
  Box,
  Button,
  Card,
  Group,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import { Effect } from 'effect';
import type { ReactNode } from 'react';

import { EvalConfigs } from '../evals-configs.ts';
import { runEvals } from '../evals-runtime.ts';
import { LoadError, formatDate } from '../evals-ui.tsx';
import { ConfigBadges } from './config-badges.tsx';

export const dynamic = 'force-dynamic';

const CARD_COLUMNS = { base: 1, sm: 2 };

const loadConfigs = Effect.fn('loadConfigs')(function* () {
  const evalConfigs = yield* EvalConfigs;
  return yield* evalConfigs.list();
});

export default async function EvalConfigsPage(): Promise<ReactNode> {
  const configs = await runEvals(loadConfigs(), 'Eval configs');
  return (
    <Stack gap="md">
      <Group justify="space-between" align="flex-start">
        <Stack gap="xs">
          <Title order={1}>Конфиги</Title>
          <Text size="sm" c="dimmed" maw="var(--mantine-breakpoint-sm)">
            Конфиг — всё, с чем агент получает задачу: модель, правила проекта,
            инструменты и промпт. Хранится в базе и после создания не меняется:
            правка делается копией. Так любой старый прогон показывает ровно те
            настройки, с которыми шёл.
          </Text>
        </Stack>
        <Button component="a" href="/evals/configs/new">
          Новый конфиг
        </Button>
      </Group>
      {configs instanceof Error ? (
        <LoadError what="конфиги" />
      ) : (
        <SimpleGrid cols={CARD_COLUMNS}>
          {configs.map((config) => (
            <Card key={config.name} withBorder radius="md" padding="lg">
              <Anchor fw={700} size="lg" href={`/evals/configs/${config.name}`}>
                {config.name}
              </Anchor>
              <Text size="xs" c="dimmed">
                создан {formatDate(config.createdAt.toISOString())}
                {config.basedOn === null ? '' : ` · копия ${config.basedOn}`}
              </Text>
              <Text size="sm" mt="sm" lineClamp={3}>
                {config.description}
              </Text>
              <Box mt="md">
                <ConfigBadges config={config} />
              </Box>
            </Card>
          ))}
        </SimpleGrid>
      )}
    </Stack>
  );
}
