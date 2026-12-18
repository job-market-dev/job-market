'use client';

import type { AgentEvals } from '@job-market/agent-evals/client';
import {
  Anchor,
  CheckboxCard,
  CheckboxIndicator,
  Group,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import { useCallback } from 'react';
import type { ReactNode } from 'react';

export type ConfigOption = Pick<
  AgentEvals.StoredConfig,
  'name' | 'description'
>;

type Toggle = (value: string, on: boolean) => void;

const TASK_COLS = { base: 1, md: 2 };

const CONFIG_COLS = { base: 1, md: 3 };

function useToggleOf(value: string, onToggle: Toggle): (on: boolean) => void {
  return useCallback(
    (on: boolean) => {
      onToggle(value, on);
    },
    [value, onToggle],
  );
}

function TaskCard({
  task,
  checked,
  onToggle,
}: Readonly<{
  task: AgentEvals.EvalTask;
  checked: boolean;
  onToggle: Toggle;
}>): ReactNode {
  const change = useToggleOf(task.id, onToggle);
  return (
    <CheckboxCard
      checked={checked}
      onChange={change}
      disabled={!task.validated}
      p="md"
      radius="md"
    >
      <Group wrap="nowrap" align="flex-start">
        <CheckboxIndicator disabled={!task.validated} />
        <Stack gap="xs">
          <Text fw={600}>
            Задача {task.id} · issue #{task.issue}
          </Text>
          <Text size="sm">{task.title}</Text>
          <Text size="xs" c="dimmed">
            {task.validated
              ? `агенту даётся до ${task.timeoutMinutes} мин`
              : 'не проверена (pnpm evals:validate), запустить нельзя'}
          </Text>
        </Stack>
      </Group>
    </CheckboxCard>
  );
}

function ConfigCard({
  config,
  checked,
  onToggle,
}: Readonly<{
  config: ConfigOption;
  checked: boolean;
  onToggle: Toggle;
}>): ReactNode {
  const change = useToggleOf(config.name, onToggle);
  return (
    <CheckboxCard checked={checked} onChange={change} p="md" radius="md">
      <Group wrap="nowrap" align="flex-start">
        <CheckboxIndicator />
        <Stack gap="xs">
          <Text fw={600}>{config.name}</Text>
          <Text size="sm" c="dimmed" lineClamp={3}>
            {config.description === '' ? 'без описания' : config.description}
          </Text>
        </Stack>
      </Group>
    </CheckboxCard>
  );
}

export function TaskPicker({
  tasks,
  chosen,
  onToggle,
}: Readonly<{
  tasks: readonly AgentEvals.EvalTask[];
  chosen: readonly string[];
  onToggle: Toggle;
}>): ReactNode {
  return (
    <Stack gap="sm">
      <Title order={3}>Задачи</Title>
      {tasks.length === 0 ? (
        <Text c="dimmed">
          Не удалось прочитать задачи из evals/tasks в main.
        </Text>
      ) : (
        <SimpleGrid cols={TASK_COLS}>
          {tasks.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              checked={chosen.includes(task.id)}
              onToggle={onToggle}
            />
          ))}
        </SimpleGrid>
      )}
    </Stack>
  );
}

export function ConfigPicker({
  configs,
  chosen,
  onToggle,
}: Readonly<{
  configs: readonly ConfigOption[];
  chosen: readonly string[];
  onToggle: Toggle;
}>): ReactNode {
  return (
    <Stack gap="sm">
      <Group justify="space-between">
        <Title order={3}>Конфиги</Title>
        <Anchor href="/evals/configs/new" size="sm">
          Новый конфиг
        </Anchor>
      </Group>
      <SimpleGrid cols={CONFIG_COLS}>
        {configs.map((config) => (
          <ConfigCard
            key={config.name}
            config={config}
            checked={chosen.includes(config.name)}
            onToggle={onToggle}
          />
        ))}
      </SimpleGrid>
    </Stack>
  );
}
