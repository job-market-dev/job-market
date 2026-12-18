'use client';

import { AgentEvals } from '@job-market/agent-evals/client';
import {
  Alert,
  Button,
  Group,
  Stack,
  TextInput,
  Textarea,
} from '@mantine/core';
import { useCallback, useMemo } from 'react';
import type { ChangeEvent, ReactNode } from 'react';

import type { SaveMode } from '../actions.ts';
import { AgentsSection } from './editor-agents.tsx';
import { ModelSection, PromptSection } from './editor-model.tsx';
import { EditorSection } from './editor-section.tsx';
import { OtherFilesSection, SkillsSection } from './editor-skills.tsx';
import { ToolsSection } from './editor-tools.tsx';
import { useConfigForm } from './use-config-form.ts';
import type { Settings } from './use-config-form.ts';

type ConfigEditorProps = Readonly<{
  mode: SaveMode;
  name: string;
  description: string;
  basedOn: string | null;
  settings: Settings;
  layer: AgentEvals.LayerFiles;
}>;

export function ConfigEditor(props: ConfigEditorProps): ReactNode {
  const form = useConfigForm(props);
  const { settings, update, setName, setDescription } = form;
  const actions = useMemo(
    () => ({
      setFile: (path: string, content: string | null) => {
        update({
          files: AgentEvals.withFileOverride(settings.files, path, content),
        });
      },
      keepFile: (path: string) => {
        update({ files: AgentEvals.withoutFileOverride(settings.files, path) });
      },
    }),
    [settings.files, update],
  );
  const changeName = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      setName(event.currentTarget.value);
    },
    [setName],
  );
  const changeDescription = useCallback(
    (event: ChangeEvent<HTMLTextAreaElement>) => {
      setDescription(event.currentTarget.value);
    },
    [setDescription],
  );
  const layerProps = { settings, update, layer: props.layer, actions };
  return (
    <Stack gap="lg">
      <EditorSection
        title="Что это за конфиг"
        hint="Имя видно в прогонах. Описание — какую гипотезу проверяет конфиг и чем он отличается от родителя."
      >
        <TextInput
          label="Имя"
          description={
            props.mode === 'update'
              ? 'Имя не меняется: на него ссылаются прошлые прогоны.'
              : 'Латиница в нижнем регистре, цифры и дефис.'
          }
          value={form.name}
          onChange={changeName}
          disabled={props.mode === 'update'}
          w={360}
        />
        <Textarea
          label="Описание"
          value={form.description}
          onChange={changeDescription}
          autosize
          minRows={3}
          maxRows={12}
        />
      </EditorSection>
      <ModelSection settings={settings} update={update} />
      <PromptSection settings={settings} update={update} />
      <ToolsSection settings={settings} update={update} />
      <AgentsSection {...layerProps} />
      <SkillsSection {...layerProps} />
      <OtherFilesSection {...layerProps} />
      {form.error === null ? null : (
        <Alert color="red" title="Не сохранено">
          {form.error}
        </Alert>
      )}
      <Group>
        <Button size="md" onClick={form.save} loading={form.pending}>
          {props.mode === 'create' ? 'Создать конфиг' : 'Сохранить'}
        </Button>
      </Group>
    </Stack>
  );
}
