import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';

import { TRIAL_LIMIT } from './config-rules.ts';
import { configNames, writeConfigs } from './config.ts';
import { loadTask, taskIds } from './task.ts';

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

export function splitList(value: string, all: readonly string[]): string[] {
  const items = value.split(/[\s,]+/u).filter(Boolean);
  return items.length === 1 && items[0] === 'all' ? [...all] : items;
}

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
        `конфига ${config} нет в evals/configs (есть: ${input.knownConfigs.join(', ')})`,
      );
  }
  for (const task of input.tasks) {
    if (!input.isValidated(task))
      throw new Error(
        `задача ${task} не проверена: запустите pnpm evals:validate ${task}`,
      );
  }
  const total = input.tasks.length * input.configs.length * input.repeats;
  if (total > TRIAL_LIMIT)
    throw new Error(
      `попыток ${total}, а за один прогон можно не больше ${TRIAL_LIMIT}: каждая тратит подписку`,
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

export function runId(date: Date, runNumber: string): string {
  return `${date.toISOString().slice(0, 10)}-${runNumber}`;
}

function isValidated(task: string): boolean {
  try {
    return loadTask(task).p2p !== null;
  } catch {
    return false;
  }
}

function main(): void {
  const { values } = parseArgs({
    options: {
      tasks: { type: 'string', default: 'all' },
      configs: { type: 'string', default: 'all' },
      repeats: { type: 'string', default: '3' },
      'run-number': {
        type: 'string',
        default: process.env['GITHUB_RUN_NUMBER'] ?? 'local',
      },
      expected: { type: 'string' },
      'configs-json': { type: 'string', default: '' },
    },
  });
  if (values['configs-json'] !== '') writeConfigs(values['configs-json']);
  const knownConfigs = configNames();
  const matrix = planMatrix({
    tasks: splitList(values.tasks, taskIds()),
    configs: splitList(values.configs, knownConfigs),
    repeats: Number(values.repeats),
    knownConfigs,
    isValidated,
  });
  const id = runId(new Date(), values['run-number']);
  if (values.expected !== undefined) {
    mkdirSync(dirname(values.expected), { recursive: true });
    writeFileSync(values.expected, JSON.stringify(matrix, null, 2));
  }
  const output = process.env['GITHUB_OUTPUT'];
  if (output !== undefined)
    appendFileSync(output, `matrix=${JSON.stringify(matrix)}\nrun_id=${id}\n`);
  console.log(`Прогон ${id}: ${matrix.length} сочетаний`);
  for (const item of matrix)
    console.log(`  ${item.task} × ${item.config} × ${item.repeat}`);
}

if (import.meta.main) main();
