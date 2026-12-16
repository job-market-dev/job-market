'use client';

import type { EvalConfigSource as Source } from '@job-market/database/values';
import {
  Alert,
  Button,
  Code,
  Group,
  Paper,
  Radio,
  RadioGroup,
  Stack,
  Text,
  TextInput,
  Textarea,
  Title,
} from '@mantine/core';
import { useActionState, type ReactNode } from 'react';

import { saveConfig, type ActionState } from '../../actions.ts';

export type ConfigDraft = {
  readonly name: string;
  readonly description: string;
  readonly model: string;
  readonly effort: string;
  readonly agentsMdRoot: Source;
  readonly agentsMdPackages: Source;
  readonly skills: Source;
  readonly allowedTools: string;
  readonly prompt: string;
  readonly basedOn: string;
};

const SOURCES: readonly { value: Source; label: string; hint: string }[] = [
  {
    value: 'main',
    label: 'Как сейчас в main',
    hint: 'из ветки, с которой запускаем прогон',
  },
  {
    value: 'base',
    label: 'Как было в момент задачи',
    hint: 'из кода до решения задачи',
  },
  { value: 'none', label: 'Без них', hint: 'файлы удаляются перед запуском' },
];

const EFFORTS = ['', 'low', 'medium', 'high', 'xhigh', 'max'] as const;

function Section({
  title,
  children,
}: Readonly<{ title: string; children: ReactNode }>): ReactNode {
  return (
    <Paper withBorder p="md" radius="md">
      <Title order={3} size="h5" mb="sm">
        {title}
      </Title>
      {children}
    </Paper>
  );
}

function SourcePicker({
  label,
  name,
  value,
}: Readonly<{ label: string; name: string; value: Source }>): ReactNode {
  return (
    <RadioGroup label={label} name={name} defaultValue={value}>
      <Stack gap="xs" mt="xs">
        {SOURCES.map((source) => (
          <Radio
            key={source.value}
            value={source.value}
            label={source.label}
            description={source.hint}
          />
        ))}
      </Stack>
    </RadioGroup>
  );
}

function NameAndModel({ draft }: Readonly<{ draft: ConfigDraft }>): ReactNode {
  return (
    <>
      <Section title="1. Название и зачем он">
        <Stack>
          <TextInput
            name="name"
            label="Имя"
            description="Латиница в нижнем регистре, цифры и дефис. Видно в прогонах"
            defaultValue={draft.name}
            required
          />
          <Textarea
            name="description"
            label="Описание"
            description="Что проверяем и что будем делать с результатом. Можно подробно"
            defaultValue={draft.description}
            autosize
            minRows={3}
            required
          />
        </Stack>
      </Section>
      <Section title="2. Модель">
        <Stack>
          <TextInput
            name="model"
            label="Модель"
            description="Как в флаге --model у Claude Code: opus, sonnet или полный id"
            defaultValue={draft.model}
            required
          />
          <RadioGroup
            name="effort"
            label="Сколько думать (effort)"
            defaultValue={draft.effort}
          >
            <Group mt="xs">
              {EFFORTS.map((effort) => (
                <Radio
                  key={effort}
                  value={effort}
                  label={effort === '' ? 'по умолчанию' : effort}
                />
              ))}
            </Group>
          </RadioGroup>
        </Stack>
      </Section>
    </>
  );
}

export function ConfigForm({
  draft,
}: Readonly<{ draft: ConfigDraft }>): ReactNode {
  const [state, action, pending] = useActionState<ActionState, FormData>(
    saveConfig,
    { error: undefined },
  );
  return (
    <form action={action}>
      <input type="hidden" name="basedOn" value={draft.basedOn} />
      <Stack maw="var(--mantine-breakpoint-md)">
        <NameAndModel draft={draft} />
        <Section title="3. Правила проекта">
          <Stack>
            <SourcePicker
              label="AGENTS.md в корне"
              name="agentsMdRoot"
              value={draft.agentsMdRoot}
            />
            <SourcePicker
              label="AGENTS.md пакетов"
              name="agentsMdPackages"
              value={draft.agentsMdPackages}
            />
            <SourcePicker
              label=".claude/skills"
              name="skills"
              value={draft.skills}
            />
          </Stack>
        </Section>
        <Section title="4. Инструменты агента">
          <Textarea
            name="allowedTools"
            label="Разрешённые инструменты"
            description="По одному на строку, как в --allowedTools: Read, Bash(pnpm:*)"
            defaultValue={draft.allowedTools}
            autosize
            minRows={6}
            ff="monospace"
          />
        </Section>
        <Section title="5. Промпт агента">
          <Text size="sm" c="dimmed" mb="xs">
            Текст, который получает агент. Обязательно оставь{' '}
            <Code>{'{{issue}}'}</Code> (номер issue) и{' '}
            <Code>{'{{instruction}}'}</Code> (текст задачи).
          </Text>
          <Textarea
            name="prompt"
            defaultValue={draft.prompt}
            autosize
            minRows={12}
            ff="monospace"
          />
        </Section>
        {state.error !== undefined && (
          <Alert color="red" role="alert">
            {state.error}
          </Alert>
        )}
        <Group>
          <Button type="submit" loading={pending}>
            Сохранить конфиг
          </Button>
          <Text size="xs" c="dimmed">
            После сохранения конфиг не меняется: правка — новой копией.
          </Text>
        </Group>
      </Stack>
    </form>
  );
}
