'use client';

import { AgentEvals } from '@job-market/agent-evals/client';
import { Autocomplete, Select, SimpleGrid, Textarea } from '@mantine/core';
import { useCallback } from 'react';
import type { ChangeEvent, ReactNode } from 'react';

import { EditorSection } from './editor-section.tsx';
import type { Settings, UpdateSettings } from './use-config-form.ts';

const NO_EFFORT = 'default';

const EFFORT_OPTIONS = [
  { value: NO_EFFORT, label: 'не задан (по умолчанию CLI)' },
  ...AgentEvals.EFFORTS.map((effort) => ({ value: effort, label: effort })),
];

const MODELS = [...AgentEvals.MODEL_SUGGESTIONS];

const COLS = { base: 1, md: 2 };

function effortOf(value: string | null): Settings['effort'] {
  return AgentEvals.EFFORTS.find((effort) => effort === value) ?? null;
}

export function ModelSection({
  settings,
  update,
}: Readonly<{ settings: Settings; update: UpdateSettings }>): ReactNode {
  const setModel = useCallback(
    (model: string) => {
      update({ model });
    },
    [update],
  );
  const setEffort = useCallback(
    (value: string | null) => {
      update({ effort: effortOf(value) });
    },
    [update],
  );
  return (
    <EditorSection
      title="Модель"
      hint="Какая модель решает задачу и сколько ей думать. Модель — алиас (opus) или точный id."
    >
      <SimpleGrid cols={COLS}>
        <Autocomplete
          label="Модель"
          data={MODELS}
          value={settings.model}
          onChange={setModel}
        />
        <Select
          label="Effort"
          data={EFFORT_OPTIONS}
          value={settings.effort ?? NO_EFFORT}
          onChange={setEffort}
          allowDeselect={false}
        />
      </SimpleGrid>
    </EditorSection>
  );
}

export function PromptSection({
  settings,
  update,
}: Readonly<{ settings: Settings; update: UpdateSettings }>): ReactNode {
  const setPrompt = useCallback(
    (event: ChangeEvent<HTMLTextAreaElement>) => {
      update({ prompt: event.currentTarget.value });
    },
    [update],
  );
  const setAppend = useCallback(
    (event: ChangeEvent<HTMLTextAreaElement>) => {
      const text = event.currentTarget.value;
      update({ append_system_prompt: text === '' ? null : text });
    },
    [update],
  );
  return (
    <EditorSection
      title="Промпт исполнителя"
      hint={`Первое сообщение агенту. ${AgentEvals.PROMPT_PLACEHOLDERS.join(' и ')} заменяются номером и текстом задачи — они обязательны.`}
    >
      <Textarea
        label="Промпт"
        value={settings.prompt}
        onChange={setPrompt}
        autosize
        minRows={12}
        maxRows={40}
      />
      <Textarea
        label="Добавка к системному промпту"
        description="Необязательно. Уходит в --append-system-prompt: правила, которые агент видит всегда."
        value={settings.append_system_prompt ?? ''}
        onChange={setAppend}
        autosize
        minRows={3}
        maxRows={20}
      />
    </EditorSection>
  );
}
