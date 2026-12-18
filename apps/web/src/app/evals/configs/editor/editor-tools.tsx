'use client';

import { AgentEvals } from '@job-market/agent-evals/client';
import {
  Checkbox,
  CheckboxGroup,
  Group,
  Stack,
  TagsInput,
  Text,
} from '@mantine/core';
import { useCallback, useMemo } from 'react';
import type { ReactNode } from 'react';

import { EditorSection } from './editor-section.tsx';
import type { Settings, UpdateSettings } from './use-config-form.ts';

const SEARCH_TOOLS = new Set(['WebSearch']);

export function ToolsSection({
  settings,
  update,
}: Readonly<{ settings: Settings; update: UpdateSettings }>): ReactNode {
  const groups = useMemo(
    () => AgentEvals.toolGroupsOf(settings.allowed_tools),
    [settings.allowed_tools],
  );
  const chosen = useMemo(
    () => ({
      standard: [...groups.standard],
      bash: [...groups.bash],
      other: [...groups.other],
      disallowed: [...settings.disallowed_tools],
    }),
    [groups, settings.disallowed_tools],
  );
  const bashOptions = useMemo(
    () => [...new Set([...AgentEvals.BASH_COMMANDS, ...groups.bash])],
    [groups.bash],
  );
  const setGroup = useCallback(
    (key: keyof AgentEvals.ToolGroups) => (values: string[]) => {
      update({
        allowed_tools: AgentEvals.toolsOf(
          Object.assign({}, groups, { [key]: values }),
        ),
      });
    },
    [groups, update],
  );
  const setStandard = useMemo(() => setGroup('standard'), [setGroup]);
  const setBash = useMemo(() => setGroup('bash'), [setGroup]);
  const setOther = useMemo(() => setGroup('other'), [setGroup]);
  const setDisallowed = useCallback(
    (values: string[]) => {
      update({ disallowed_tools: values });
    },
    [update],
  );
  return (
    <EditorSection
      title="Инструменты"
      hint="Что агенту можно без спроса (--allowedTools). Всё остальное в неинтерактивном режиме недоступно. Запреты (--disallowedTools) сильнее разрешений."
    >
      <CheckboxGroup
        label="Стандартные"
        value={chosen.standard}
        onChange={setStandard}
      >
        <Group gap="md" mt="xs">
          {AgentEvals.STANDARD_TOOLS.map((tool) => (
            <Checkbox
              key={tool}
              value={tool}
              label={
                SEARCH_TOOLS.has(tool)
                  ? `${tool} (может найти ответ в сети)`
                  : tool
              }
            />
          ))}
        </Group>
      </CheckboxGroup>
      <CheckboxGroup
        label="Команды Bash"
        description="Каждая — правило Bash(команда:*)."
        value={chosen.bash}
        onChange={setBash}
      >
        <Group gap="md" mt="xs">
          {bashOptions.map((command) => (
            <Checkbox key={command} value={command} label={command} />
          ))}
        </Group>
      </CheckboxGroup>
      <Stack gap="xs">
        <TagsInput
          label="Другие разрешения"
          description="Любые правила CLI как есть, например mcp__server__tool или Bash(docker compose:*). Enter — добавить."
          value={chosen.other}
          onChange={setOther}
        />
        <TagsInput
          label="Запрещено"
          description="Например WebSearch или Bash(gh:*)."
          value={chosen.disallowed}
          onChange={setDisallowed}
        />
      </Stack>
      <Text size="xs" c="dimmed">
        Сейчас разрешено правил: {settings.allowed_tools.length}, запрещено:{' '}
        {settings.disallowed_tools.length}.
      </Text>
    </EditorSection>
  );
}
