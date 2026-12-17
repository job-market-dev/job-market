import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const INFRASTRUCTURE_PACKAGES = new Set([
  'database',
  'geo',
  'oxfmt-config',
  'oxlint-config',
  'typescript-config',
]);

const ROOT_FILES = new Set([
  'index.ts',
  'api.ts',
  'client.ts',
  'client-api.ts',
]);
const CATEGORY_FILES = [
  'schemas.ts',
  'types.ts',
  'errors.ts',
  'constants.ts',
  'functions.ts',
] as const;
const FOLDER_DIRS = new Set(['methods', 'internal', 'spec']);
const EXPORTED_CONST = /^export const (\w+)\b/gmu;
const EXPORTED_TYPE = /^export type (\w+)\b/gmu;
const SERVICE_MARK = 'Context.Service<';
const EXPORT_FROM = /^export (?:type )?(?:\{[^}]*\}|\*) from '([^']+)';$/gmu;
const PACKAGE_IMPORT =
  /import (type )?\{([^}]*)\} from '@job-market\/([a-z-]+)(\/client)?';/gu;

export function namespaceOf(packageName: string): string {
  return packageName
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join('');
}

export function templatePackages(root: string): readonly string[] {
  return readdirSync(join(root, 'packages'))
    .filter((name) => !INFRASTRUCTURE_PACKAGES.has(name))
    .filter((name) => existsSync(join(root, 'packages', name, 'package.json')))
    .toSorted();
}

function entryProblems(src: string, name: string): readonly string[] {
  const problems: string[] = [];
  const expected = (target: string) =>
    `export * as ${namespaceOf(name)} from './${target}';`;
  const read = (file: string) =>
    existsSync(join(src, file))
      ? readFileSync(join(src, file), 'utf8').trim()
      : undefined;
  if (read('index.ts') !== expected('api.ts'))
    problems.push(`index.ts — ровно одна строка: ${expected('api.ts')}`);
  if (read('api.ts') === undefined) problems.push('нет api.ts');
  const client = read('client.ts');
  const clientApi = read('client-api.ts');
  if ((client === undefined) !== (clientApi === undefined))
    problems.push('client.ts и client-api.ts бывают только вместе');
  if (client !== undefined && client !== expected('client-api.ts'))
    problems.push(
      `client.ts — ровно одна строка: ${expected('client-api.ts')}`,
    );
  return problems;
}

function exportsProblems(packageDir: string, src: string): readonly string[] {
  const manifest = JSON.parse(
    readFileSync(join(packageDir, 'package.json'), 'utf8'),
  ) as { readonly exports?: Readonly<Record<string, string>> };
  const expected: Record<string, string> = { '.': './src/index.ts' };
  if (existsSync(join(src, 'client.ts')))
    expected['./client'] = './src/client.ts';
  return JSON.stringify(manifest.exports ?? {}) === JSON.stringify(expected)
    ? []
    : [`package.json: exports — только ${JSON.stringify(expected)}`];
}

function isServiceFile(path: string): boolean {
  return readFileSync(path, 'utf8').includes(SERVICE_MARK);
}

export function schemaTypeProblems(
  file: string,
  text: string,
): readonly string[] {
  const types = new Set(
    [...text.matchAll(EXPORTED_TYPE)].map((match) => match[1] ?? ''),
  );
  return [...text.matchAll(EXPORTED_CONST)]
    .map((match) => match[1] ?? '')
    .filter((name) => !types.has(name))
    .map(
      (name) =>
        `${file}: у схемы ${name} нет типа с тем же именем — export type ${name} = typeof ${name}.Type`,
    );
}

function folderProblems(src: string, folder: string): readonly string[] {
  const dir = join(src, folder);
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory())
      return FOLDER_DIRS.has(entry)
        ? []
        : [
            `${folder}/${entry}/ — в папке дела только methods/, internal/, spec/`,
          ];
    if (entry === 'schemas.ts')
      return schemaTypeProblems(
        `${folder}/${entry}`,
        readFileSync(path, 'utf8'),
      );
    if ((CATEGORY_FILES as readonly string[]).includes(entry)) return [];
    if (entry.endsWith('.ts') && isServiceFile(path)) return [];
    return [
      `${folder}/${entry} — не сервис и не файл категории: служебный код клади в ${folder}/internal/`,
    ];
  });
}

function categoryRank(target: string, src: string): number | undefined {
  if (target === './client-api.ts') return 1;
  const file = target.split('/').at(-1) ?? '';
  const category = (CATEGORY_FILES as readonly string[]).indexOf(file);
  if (category !== -1) return category + 1;
  const path = join(src, target);
  return existsSync(path) && isServiceFile(path) ? 0 : undefined;
}

function apiProblems(src: string, file: string): readonly string[] {
  if (!existsSync(join(src, file))) return [];
  const targets = [
    ...readFileSync(join(src, file), 'utf8').matchAll(EXPORT_FROM),
  ].map((match) => match[1] ?? '');
  const problems: string[] = [];
  let previous = 0;
  for (const target of targets) {
    const rank = categoryRank(target, src);
    if (rank === undefined) {
      problems.push(
        `${file}: ${target} — экспортируют только сервисы и файлы категорий`,
      );
      continue;
    }
    if (file === 'client-api.ts' && rank === 0)
      problems.push(`client-api.ts: ${target} — сервис браузеру не отдают`);
    if (rank < previous)
      problems.push(
        `${file}: ${target} — порядок: сервисы, schemas, types, errors, constants, functions`,
      );
    previous = Math.max(previous, rank);
  }
  return problems;
}

export function packageProblems(root: string, name: string): readonly string[] {
  const packageDir = join(root, 'packages', name);
  const src = join(packageDir, 'src');
  const rootEntries = readdirSync(src).flatMap((entry) => {
    if (statSync(join(src, entry)).isDirectory())
      return entry === 'spec' ? [] : folderProblems(src, entry);
    return ROOT_FILES.has(entry)
      ? []
      : [
          `${entry} — в корне src только index.ts, api.ts, client.ts, client-api.ts`,
        ];
  });
  return [
    ...entryProblems(src, name),
    ...exportsProblems(packageDir, src),
    ...rootEntries,
    ...apiProblems(src, 'api.ts'),
    ...apiProblems(src, 'client-api.ts'),
  ].map((problem) => `packages/${name}: ${problem}`);
}

export function importProblems(
  file: string,
  text: string,
  templates: ReadonlySet<string>,
): readonly string[] {
  return [...text.matchAll(PACKAGE_IMPORT)].flatMap((match) => {
    const name = match[3] ?? '';
    if (!templates.has(name)) return [];
    const names = (match[2] ?? '')
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    const namespace = namespaceOf(name);
    return names.length === 1 && names[0] === namespace
      ? []
      : [`${file}: из @job-market/${name} импортируют только { ${namespace} }`];
  });
}

export function sourceFiles(root: string, dir: string): readonly string[] {
  return readdirSync(join(root, dir)).flatMap((entry) => {
    if (entry === 'node_modules' || entry.startsWith('.')) return [];
    const path = join(dir, entry);
    if (statSync(join(root, path)).isDirectory())
      return sourceFiles(root, path);
    return /\.tsx?$/u.test(entry) ? [relative('.', path)] : [];
  });
}
