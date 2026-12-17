import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';

import { parseConfig } from './config.ts';
import { isRecord, isStringArray, parseJson } from './json.ts';
import { repoDir } from './shell.ts';
import { changedPaths, fileSnapshots, gitReader } from './snapshot.ts';
import type { FileSnapshot } from './snapshot.ts';
import { loadTask } from './task.ts';
import type { Task } from './task.ts';
import type { ConfigSnapshot } from './types.ts';

export type PlannedTask = {
  readonly task: string;
  readonly issue: number;
  readonly title: string;
  readonly instruction: string;
  readonly base_sha: string;
  readonly reference_sha: string;
  readonly reference_files: readonly FileSnapshot[];
};

export const matrixLimit = 256;

export type Combination = {
  readonly task: string;
  readonly config: string;
  readonly repeat: number;
};

export type PlanInput = {
  readonly tasks: readonly string[];
  readonly configs: readonly string[];
  readonly repeats: number;
  readonly knownConfigs: readonly string[];
  readonly isValidated: (task: string) => boolean;
};

export function planMatrix(input: PlanInput): Combination[] {
  if (!Number.isInteger(input.repeats) || input.repeats < 1)
    throw new Error(
      `повторов должно быть целое число от 1, сейчас ${input.repeats}`,
    );
  if (input.tasks.length === 0) throw new Error('не выбрано ни одной задачи');
  if (input.configs.length === 0)
    throw new Error('не выбрано ни одного конфига');
  for (const config of input.configs) {
    if (!input.knownConfigs.includes(config))
      throw new Error(
        `конфига ${config} нет в прогоне (есть: ${input.knownConfigs.join(', ')})`,
      );
  }
  for (const task of input.tasks) {
    if (!input.isValidated(task))
      throw new Error(
        `задача ${task} не проверена: запустите pnpm evals:validate ${task}`,
      );
  }
  const total = input.tasks.length * input.configs.length * input.repeats;
  if (total > matrixLimit)
    throw new Error(
      `сочетаний ${total}, а GitHub Actions запускает не больше ${matrixLimit} заданий в одной матрице`,
    );
  return input.tasks.flatMap((task) =>
    input.configs.flatMap((config) =>
      Array.from({ length: input.repeats }, (_, index) => ({
        task,
        config,
        repeat: index + 1,
      })),
    ),
  );
}

function isValidated(task: string): boolean {
  try {
    return loadTask(task).p2p !== null;
  } catch {
    return false;
  }
}

export type RunFile = {
  readonly id: number;
  readonly tasks: readonly string[];
  readonly repeats: number;
  readonly configs: readonly ConfigSnapshot[];
};

export function parseRunFile(value: unknown): RunFile {
  if (
    !isRecord(value) ||
    typeof value['id'] !== 'number' ||
    !isStringArray(value['tasks']) ||
    typeof value['repeats'] !== 'number' ||
    !Array.isArray(value['configs'])
  )
    throw new Error('файл прогона: нужен { id, tasks, repeats, configs }');
  return {
    id: value['id'],
    tasks: value['tasks'],
    repeats: value['repeats'],
    configs: value['configs'].map((config: unknown) => parseConfig(config)),
  };
}

export function plannedTask(task: Task, repo: string): PlannedTask {
  return {
    task: task.id,
    issue: task.issue,
    title: task.title,
    instruction: task.instruction,
    base_sha: task.baseSha,
    reference_sha: task.referenceSha,
    reference_files: fileSnapshots({
      read: gitReader(repo),
      before: task.baseSha,
      after: task.referenceSha,
      paths: changedPaths(repo, task.baseSha, task.referenceSha),
    }),
  };
}

function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value, null, 2));
}

function main(): void {
  const { values } = parseArgs({
    options: {
      'run-file': { type: 'string' },
      out: { type: 'string' },
    },
  });
  if (values['run-file'] === undefined || values.out === undefined)
    throw new Error('нужны --run-file и --out');
  const run = parseRunFile(parseJson(readFileSync(values['run-file'], 'utf8')));
  const matrix = planMatrix({
    tasks: run.tasks,
    configs: run.configs.map((config) => config.name),
    repeats: run.repeats,
    knownConfigs: run.configs.map((config) => config.name),
    isValidated,
  });
  for (const config of run.configs)
    writeJson(join(values.out, 'configs', `${config.name}.json`), config);
  writeJson(
    join(values.out, 'tasks.json'),
    run.tasks.map((id) => plannedTask(loadTask(id), repoDir)),
  );
  writeJson(join(values.out, 'expected.json'), matrix);
  const id = String(run.id);
  const output = process.env['GITHUB_OUTPUT'];
  if (output !== undefined)
    appendFileSync(output, `matrix=${JSON.stringify(matrix)}\nrun_id=${id}\n`);
  console.log(`Прогон ${id}: ${matrix.length} сочетаний`);
  for (const item of matrix)
    console.log(`  ${item.task} × ${item.config} × ${item.repeat}`);
}

if (import.meta.main) main();
