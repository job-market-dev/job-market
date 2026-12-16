import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { parse, stringify } from 'smol-toml';

import { evalsDir } from './shell.ts';

export const tasksDir = join(evalsDir, 'tasks');

export const defaultTimeoutMinutes = 45;

export type TaskFields = {
  readonly id: string;
  readonly issue: number;
  readonly title: string;
  readonly baseSha: string;
  readonly referenceSha: string;
  readonly timeoutMinutes: number;
  readonly hiddenTests: readonly string[];
  readonly p2p: readonly string[] | null;
};

export type Task = TaskFields & {
  readonly instruction: string;
  readonly dir: string;
};

const shaPattern = /^[0-9a-f]{40}$/u;

function fieldError(source: string, field: string, problem: string): Error {
  return new Error(`${source}: поле ${field} ${problem}`);
}

function readString(
  data: Record<string, unknown>,
  field: string,
  source: string,
): string {
  const value = data[field];
  if (value === undefined) throw fieldError(source, field, 'отсутствует');
  if (typeof value === 'string' && value !== '') return value;
  if (typeof value === 'number' && field === 'id') return String(value);
  throw fieldError(source, field, 'должно быть непустой строкой');
}

function readSha(
  data: Record<string, unknown>,
  field: string,
  source: string,
): string {
  const value = readString(data, field, source);
  if (!shaPattern.test(value))
    throw fieldError(
      source,
      field,
      `должно быть sha из 40 hex-символов, а не «${value}»`,
    );
  return value;
}

function readPositiveInteger(
  data: Record<string, unknown>,
  field: string,
  source: string,
): number {
  const value = data[field];
  if (value === undefined) throw fieldError(source, field, 'отсутствует');
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw fieldError(source, field, 'должно быть целым числом больше 0');
  }
  return value;
}

function readPaths(
  data: Record<string, unknown>,
  field: string,
  source: string,
): string[] | undefined {
  const value = data[field];
  if (value === undefined) return undefined;
  if (
    !Array.isArray(value) ||
    !value.every(
      (item): item is string => typeof item === 'string' && item !== '',
    )
  ) {
    throw fieldError(source, field, 'должно быть списком путей');
  }
  return value;
}

export function parseTaskToml(text: string, source = 'task.toml'): TaskFields {
  const data = parse(text) as Record<string, unknown>;
  const hiddenTests = readPaths(data, 'hidden_tests', source);
  if (hiddenTests === undefined)
    throw fieldError(source, 'hidden_tests', 'отсутствует');
  return {
    id: readString(data, 'id', source),
    issue: readPositiveInteger(data, 'issue', source),
    title: readString(data, 'title', source),
    baseSha: readSha(data, 'base_sha', source),
    referenceSha: readSha(data, 'reference_sha', source),
    timeoutMinutes: readPositiveInteger(data, 'timeout_minutes', source),
    hiddenTests,
    p2p: readPaths(data, 'p2p', source) ?? null,
  };
}

type TomlValue = string | number | readonly string[];

function tomlLine(key: string, value: TomlValue): string {
  if (typeof value === 'string' || typeof value === 'number')
    return stringify({ [key]: value }).trim();
  if (value.length === 0) return `${key} = []`;
  return `${key} = [\n${value.map((item) => `  ${JSON.stringify(item)},\n`).join('')}]`;
}

export function formatTaskToml(fields: TaskFields): string {
  const entries: [string, TomlValue][] = [
    ['id', fields.id],
    ['issue', fields.issue],
    ['title', fields.title],
    ['base_sha', fields.baseSha],
    ['reference_sha', fields.referenceSha],
    ['timeout_minutes', fields.timeoutMinutes],
    ['hidden_tests', fields.hiddenTests],
  ];
  if (fields.p2p !== null) entries.push(['p2p', fields.p2p]);
  return `${entries.map(([key, value]) => tomlLine(key, value)).join('\n')}\n`;
}

export function loadTask(id: string, root = tasksDir): Task {
  const dir = join(root, id);
  const tomlPath = join(dir, 'task.toml');
  if (!existsSync(tomlPath))
    throw new Error(`задачи ${id} нет: не найден ${tomlPath}`);
  const fields = parseTaskToml(readFileSync(tomlPath, 'utf8'), tomlPath);
  if (fields.id !== id)
    throw fieldError(
      tomlPath,
      'id',
      `равно «${fields.id}», а папка задачи — ${id}`,
    );
  const instructionPath = join(dir, 'instruction.md');
  if (!existsSync(instructionPath))
    throw new Error(`у задачи ${id} нет instruction.md`);
  return { ...fields, instruction: readFileSync(instructionPath, 'utf8'), dir };
}

export function taskIds(root = tasksDir): string[] {
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() && existsSync(join(root, entry.name, 'task.toml')),
    )
    .map((entry) => entry.name)
    .toSorted((left, right) =>
      left.localeCompare(right, 'en', { numeric: true }),
    );
}

export function writeTaskFields(dir: string, fields: TaskFields): void {
  writeFileSync(join(dir, 'task.toml'), formatTaskToml(fields));
}
