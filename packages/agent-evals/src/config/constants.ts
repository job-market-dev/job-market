export const LAYER_SOURCES = ['main', 'base', 'none'] as const;

export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;

export const MODEL_SUGGESTIONS = [
  'opus',
  'sonnet',
  'haiku',
  'claude-opus-5-5',
  'claude-sonnet-5-5',
  'claude-haiku-5-5',
  'claude-fable-5-2',
] as const;

export const STANDARD_TOOLS = [
  'Read',
  'Write',
  'Edit',
  'MultiEdit',
  'Glob',
  'Grep',
  'WebFetch',
  'WebSearch',
  'Task',
  'TodoWrite',
  'NotebookEdit',
] as const;

export const BASH_COMMANDS = [
  'git',
  'gh',
  'pnpm',
  'node',
  'npx',
  'ls',
  'cat',
  'find',
  'head',
  'tail',
  'wc',
  'jq',
  'grep',
  'sed',
  'mkdir',
  'mv',
  'cp',
  'rm',
] as const;

export const PROMPT_PLACEHOLDERS = ['{{issue}}', '{{instruction}}'] as const;

export const CONFIG_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,62}$/u;

export const SKILLS_DIR = '.claude/skills';
