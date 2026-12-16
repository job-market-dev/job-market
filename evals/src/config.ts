import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { parse } from 'yaml';

import { isRecord, isStringArray } from './json.ts';
import { evalsDir } from './shell.ts';
import type { ConfigSnapshot, Source } from './types.ts';

export const configsDir = join(evalsDir, 'configs');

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
  if (typeof value === 'string' && value !== '') return value;
  return fail(name, field, 'должно быть непустой строкой');
}

function readTools(
  name: string,
  data: Record<string, unknown>,
): readonly string[] {
  const value = data['allowed_tools'];
  if (isStringArray(value) && value.length > 0) return value;
  return fail(name, 'allowed_tools', 'должно быть непустым списком строк');
}

function readEffort(
  name: string,
  data: Record<string, unknown>,
): string | null {
  const value = data['effort'];
  if (value === undefined || value === null) return null;
  if (typeof value === 'string' && value !== '') return value;
  return fail(name, 'effort', 'должно быть строкой или null');
}

export function parseConfig(name: string, text: string): ConfigSnapshot {
  const record: unknown = parse(text);
  if (!isRecord(record))
    return fail(name, '(файл)', 'должен быть объектом YAML');
  if (record['name'] !== undefined && record['name'] !== name) {
    return fail(
      name,
      'name',
      `не совпадает с именем файла (${JSON.stringify(record['name'])})`,
    );
  }
  return {
    name,
    description: readText(name, record, 'description'),
    model: readText(name, record, 'model'),
    effort: readEffort(name, record),
    agents_md_root: readSource(name, record, 'agents_md_root'),
    agents_md_packages: readSource(name, record, 'agents_md_packages'),
    skills: readSource(name, record, 'skills'),
    allowed_tools: readTools(name, record),
  };
}

export function loadConfig(name: string): ConfigSnapshot {
  return parseConfig(
    name,
    readFileSync(join(configsDir, `${name}.yaml`), 'utf8'),
  );
}

export function configNames(): string[] {
  return readdirSync(configsDir)
    .filter((file) => file.endsWith('.yaml'))
    .map((file) => file.slice(0, -'.yaml'.length))
    .toSorted();
}

export function bypassesFilter(config: ConfigSnapshot): readonly string[] {
  return config.allowed_tools.filter((tool) => searchTools.has(tool));
}
