import { readFileSync } from 'node:fs';

import { isRecord, isStringArray, parseJson } from './json.ts';
import type {
  ConfigSettings,
  ConfigSnapshot,
  LayerFile,
  Source,
} from './types.ts';

const sources: readonly Source[] = ['main', 'base', 'none'];

const searchTools = new Set(['WebSearch']);

function fail(name: string, field: string, problem: string): never {
  throw new Error(`конфиг ${name}: поле ${field} ${problem}`);
}

function readSource(
  name: string,
  data: Record<string, unknown>,
  field: string,
): Source {
  const value = data[field];
  const source = sources.find((item) => item === value);
  if (source !== undefined) return source;
  return fail(
    name,
    field,
    `должно быть одним из: ${sources.join(', ')}; сейчас «${String(value)}»`,
  );
}

function readText(
  name: string,
  data: Record<string, unknown>,
  field: string,
): string {
  const value = data[field];
  if (typeof value === 'string' && value.trim() !== '') return value;
  return fail(name, field, 'должно быть непустой строкой');
}

function readOptionalText(
  name: string,
  data: Record<string, unknown>,
  field: string,
): string | null {
  const value = data[field];
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'string') return value;
  return fail(name, field, 'должно быть строкой или null');
}

function readList(
  name: string,
  data: Record<string, unknown>,
  field: string,
): readonly string[] {
  const value = data[field] ?? [];
  if (isStringArray(value)) return value;
  return fail(name, field, 'должно быть списком строк');
}

export function skillNameProblem(skill: string): string | undefined {
  if (skill === '' || skill === '.' || skill === '..' || /[\\/]/u.test(skill))
    return `имя skill «${skill}» должно быть одним именем папки, без /, \\ и ..`;
  return undefined;
}

function readSkillNames(
  name: string,
  data: Record<string, unknown>,
): readonly string[] {
  const skills = readList(name, data, 'skills_disabled');
  for (const skill of skills) {
    const problem = skillNameProblem(skill);
    if (problem !== undefined) fail(name, 'skills_disabled', problem);
  }
  return skills;
}

export function layerPathProblem(path: string): string | undefined {
  const parts = path.split('/');
  if (
    path === '' ||
    path.startsWith('/') ||
    path.includes('\\') ||
    parts.some((part) => part === '' || part === '.' || part === '..') ||
    parts[0] === '.git'
  )
    return `путь «${path}» должен быть относительным путём внутри репозитория, без .., \\ и .git`;
  if (parts.at(-1) === 'CLAUDE.md')
    return `«${path}»: CLAUDE.md отключает AGENTS.md, в рабочую копию его не кладём`;
  return undefined;
}

function readFiles(
  name: string,
  data: Record<string, unknown>,
): readonly LayerFile[] {
  const value = data['files'] ?? [];
  if (!Array.isArray(value)) return fail(name, 'files', 'должно быть списком');
  return value.map((item: unknown) => {
    if (!isRecord(item) || typeof item['path'] !== 'string')
      return fail(name, 'files', 'каждый элемент — { path, content }');
    const problem = layerPathProblem(item['path']);
    if (problem !== undefined) return fail(name, 'files', problem);
    const content = item['content'];
    if (content !== null && typeof content !== 'string')
      return fail(name, 'files', `у ${item['path']} content — строка или null`);
    return { path: item['path'], content };
  });
}

function readPrompt(name: string, data: Record<string, unknown>): string {
  const prompt = readText(name, data, 'prompt');
  for (const placeholder of ['{{issue}}', '{{instruction}}']) {
    if (!prompt.includes(placeholder))
      fail(name, 'prompt', `должно содержать ${placeholder}`);
  }
  return prompt;
}

function readSettings(name: string, value: unknown): ConfigSettings {
  if (!isRecord(value)) return fail(name, 'settings', 'должно быть объектом');
  const tools = readList(name, value, 'allowed_tools');
  if (tools.length === 0)
    fail(name, 'allowed_tools', 'должно быть непустым списком строк');
  return {
    model: readText(name, value, 'model'),
    effort: readOptionalText(name, value, 'effort'),
    prompt: readPrompt(name, value),
    append_system_prompt: readOptionalText(name, value, 'append_system_prompt'),
    agents_md_root: readSource(name, value, 'agents_md_root'),
    agents_md_packages: readSource(name, value, 'agents_md_packages'),
    skills: readSource(name, value, 'skills'),
    skills_disabled: readSkillNames(name, value),
    files: readFiles(name, value),
    allowed_tools: tools,
    disallowed_tools: readList(name, value, 'disallowed_tools'),
  };
}

export function parseConfig(value: unknown): ConfigSnapshot {
  if (!isRecord(value) || typeof value['name'] !== 'string')
    throw new Error('конфиг: нужен объект { name, description, settings }');
  const name = value['name'];
  return {
    name,
    description:
      typeof value['description'] === 'string' ? value['description'] : '',
    settings: readSettings(name, value['settings']),
  };
}

export function loadConfigFile(path: string): ConfigSnapshot {
  return parseConfig(parseJson(readFileSync(path, 'utf8')));
}

export function bypassesFilter(config: ConfigSnapshot): readonly string[] {
  return config.settings.allowed_tools.filter((tool) => searchTools.has(tool));
}
