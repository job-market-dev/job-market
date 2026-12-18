'use client';

import { AgentEvals } from '@job-market/agent-evals/client';
import { SimpleGrid, Stack, Text } from '@mantine/core';
import { useCallback, useMemo } from 'react';
import type { ReactNode } from 'react';

import { AddFile } from './add-file.tsx';
import { EditorSection } from './editor-section.tsx';
import { FileOverride } from './file-override.tsx';
import type { FileActions } from './file-override.tsx';
import { LayerSourcePicker } from './layer-source.tsx';
import type { Settings, UpdateSettings } from './use-config-form.ts';

const COLS = { base: 1, md: 2 };

function agentsPathOf(value: string): string {
  return value.endsWith('AGENTS.md')
    ? value
    : `${value.replace(/\/$/u, '')}/AGENTS.md`;
}

export type LayerProps = Readonly<{
  settings: Settings;
  update: UpdateSettings;
  layer: AgentEvals.LayerFiles;
  actions: FileActions;
}>;

export function AgentsSection({
  settings,
  update,
  layer,
  actions,
}: LayerProps): ReactNode {
  const own = useMemo(
    () =>
      settings.files
        .map((file) => file.path)
        .filter(
          (path) =>
            AgentEvals.isAgentsMd(path) && !layer.agentsMd.includes(path),
        ),
    [settings.files, layer.agentsMd],
  );
  const setRoot = useCallback(
    (source: AgentEvals.LayerSource) => {
      update({ agents_md_root: source });
    },
    [update],
  );
  const setPackages = useCallback(
    (source: AgentEvals.LayerSource) => {
      update({ agents_md_packages: source });
    },
    [update],
  );
  const add = useCallback(
    (path: string) => {
      actions.setFile(path, '');
    },
    [actions],
  );
  return (
    <EditorSection
      title="AGENTS.md"
      hint="Откуда взять правила для агента. Сначала применяется источник, потом правки отдельных файлов ниже: свой текст или удаление."
    >
      <SimpleGrid cols={COLS}>
        <LayerSourcePicker
          label="Корневой AGENTS.md"
          value={settings.agents_md_root}
          onChange={setRoot}
        />
        <LayerSourcePicker
          label="AGENTS.md в пакетах и приложениях"
          value={settings.agents_md_packages}
          onChange={setPackages}
        />
      </SimpleGrid>
      <Stack gap="xs">
        <Text fw={600} size="sm">
          Отдельные файлы
        </Text>
        {[...layer.agentsMd, ...own].map((path) => (
          <FileOverride
            key={path}
            path={path}
            content={AgentEvals.fileOverride(settings.files, path)}
            inMain={layer.agentsMd.includes(path)}
            actions={actions}
          />
        ))}
        <AddFile
          label="Новый AGENTS.md"
          placeholder="packages/vacancies"
          pathOf={agentsPathOf}
          onAdd={add}
        />
      </Stack>
    </EditorSection>
  );
}
