import type { ConfigSettings, ConfigSnapshot } from '../types.ts';

const tools = ['Read', 'Edit', 'WebFetch', 'Bash(gh:*)', 'Bash(pnpm:*)'];

const currentSettings: ConfigSettings = {
  model: 'opus',
  effort: null,
  prompt: 'Задача {{issue}}\n\n{{instruction}}',
  append_system_prompt: null,
  agents_md_root: 'main',
  agents_md_packages: 'base',
  skills: 'main',
  skills_disabled: [],
  files: [],
  allowed_tools: tools,
  disallowed_tools: [],
};

export function configFixture(
  name: 'current' | 'bare',
  overrides: Partial<ConfigSettings> = {},
): ConfigSnapshot {
  const settings: ConfigSettings =
    name === 'current'
      ? currentSettings
      : {
          ...currentSettings,
          agents_md_root: 'none',
          agents_md_packages: 'none',
          skills: 'none',
        };
  return { name, description: name, settings: { ...settings, ...overrides } };
}
