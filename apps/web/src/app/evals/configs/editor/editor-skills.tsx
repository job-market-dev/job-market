'use client';

import { AgentEvals } from '@job-market/agent-evals/client';
import { Stack, Switch, Text } from '@mantine/core';
import { useCallback, useMemo } from 'react';
import type { ReactNode } from 'react';

import { AddFile } from './add-file.tsx';
import type { LayerProps } from './editor-agents.tsx';
import { EditorSection } from './editor-section.tsx';
import { FileOverride } from './file-override.tsx';
import { LayerSourcePicker } from './layer-source.tsx';

const SKILL_TEMPLATE = `---
name: my-skill
description: Когда агенту читать этот skill.
---
`;

function skillPathOf(value: string): string {
  return AgentEvals.skillFilePath(value);
}

function SkillRow({
  skill,
  inMain,
  settings,
  update,
  actions,
}: LayerProps & Readonly<{ skill: string; inMain: boolean }>): ReactNode {
  const path = AgentEvals.skillFilePath(skill);
  const disabled = settings.skills_disabled.includes(skill);
  const toggle = useCallback(() => {
    update({
      skills_disabled: disabled
        ? settings.skills_disabled.filter((name) => name !== skill)
        : [...settings.skills_disabled, skill],
    });
  }, [update, disabled, settings.skills_disabled, skill]);
  return (
    <Stack gap={4}>
      <Switch
        label={`${skill}${disabled ? ' — выключен' : ''}`}
        checked={!disabled}
        onChange={toggle}
      />
      {disabled ? null : (
        <FileOverride
          path={path}
          content={AgentEvals.fileOverride(settings.files, path)}
          inMain={inMain}
          actions={actions}
        />
      )}
    </Stack>
  );
}

export function SkillsSection(props: LayerProps): ReactNode {
  const { settings, update, layer, actions } = props;
  const own = useMemo(
    () =>
      settings.files
        .map((file) => AgentEvals.skillOf(file.path))
        .filter(
          (skill): skill is string =>
            skill !== undefined && !layer.skills.includes(skill),
        ),
    [settings.files, layer.skills],
  );
  const setSource = useCallback(
    (source: AgentEvals.LayerSource) => {
      update({ skills: source });
    },
    [update],
  );
  const add = useCallback(
    (path: string) => {
      actions.setFile(path, SKILL_TEMPLATE);
    },
    [actions],
  );
  return (
    <EditorSection
      title="Skills"
      hint="Папка .claude/skills. Источник задаёт набор целиком, переключатели выключают отдельные skills, текст SKILL.md можно заменить."
    >
      <LayerSourcePicker
        label="Источник"
        value={settings.skills}
        onChange={setSource}
      />
      {settings.skills === 'none' ? (
        <Text size="sm" c="dimmed">
          Skills из репозитория убраны. Свои skills ниже всё равно добавятся.
        </Text>
      ) : null}
      <Stack gap="md">
        {[...new Set([...layer.skills, ...own])].map((skill) => (
          <SkillRow
            key={skill}
            skill={skill}
            inMain={layer.skills.includes(skill)}
            settings={settings}
            update={update}
            layer={layer}
            actions={actions}
          />
        ))}
      </Stack>
      <AddFile
        label="Свой skill"
        placeholder="effect-services"
        pathOf={skillPathOf}
        onAdd={add}
      />
    </EditorSection>
  );
}

function otherPathOf(value: string): string {
  return value;
}

export function OtherFilesSection({
  settings,
  actions,
}: LayerProps): ReactNode {
  const add = useCallback(
    (path: string) => {
      actions.setFile(path, '');
    },
    [actions],
  );
  return (
    <EditorSection
      title="Другие файлы"
      hint="Любой файл рабочей копии агента: .claude/settings.json, конфиг линтера, любой исходник (CLAUDE.md нельзя: он отключает AGENTS.md). Свой текст или удаление."
    >
      {settings.files
        .filter((file) => AgentEvals.fileGroupOf(file.path) === 'other')
        .map((file) => (
          <FileOverride
            key={file.path}
            path={file.path}
            content={file.content}
            inMain={false}
            actions={actions}
          />
        ))}
      <AddFile
        label="Путь файла"
        placeholder=".claude/settings.json"
        pathOf={otherPathOf}
        onAdd={add}
      />
    </EditorSection>
  );
}
