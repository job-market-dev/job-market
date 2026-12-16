import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

import { shellQuote } from './shell.ts';
import type { Exec } from './shell.ts';
import type { Task } from './task.ts';
import type { TestSummary } from './types.ts';

export const defaultDatabaseUrl =
  'postgres://job_market:job_market@localhost:5433/job_market_test';

export type TestRunOptions = {
  readonly task: Task;
  readonly workdir: string;
  readonly exec: Exec;
  readonly databaseUrl: string;
};

export type TestRun = {
  readonly summary: TestSummary;
  readonly log: string;
};

const testTimeoutSeconds = 1800;

const resetDatabaseScript = String.raw`
const { createRequire } = require('node:module');
const { join } = require('node:path');
const load = createRequire(join(process.cwd(), 'node_modules', '.pnpm', 'node_modules', 'noop.js'));
const { Client } = load('pg');
const client = new Client({ connectionString: process.env.DATABASE_URL });
const sql = "DO $$ DECLARE name text; BEGIN FOR name IN SELECT nspname FROM pg_namespace WHERE nspname NOT LIKE 'pg\\_%' AND nspname <> 'information_schema' LOOP EXECUTE format('DROP SCHEMA %I CASCADE', name); END LOOP; END $$; CREATE SCHEMA public;";
client.connect().then(() => client.query(sql)).then(() => client.end()).catch((error) => { console.error(error); process.exit(1); });
`;

function databaseEnv(databaseUrl: string): Record<string, string> {
  return { DATABASE_URL: databaseUrl, EVAL_DATABASE_URL: databaseUrl };
}

export function parseTestSummary(output: string, code: number): TestSummary {
  const count = (name: string) =>
    [...output.matchAll(new RegExp(String.raw`ℹ ${name} (\d+)`, 'gu'))].reduce(
      (sum, match) => sum + Number(match[1]),
      0,
    );
  const total = count('tests');
  const failed = count('fail');
  return { ok: code === 0 && total > 0, passed: count('pass'), failed, total };
}

export function resetDatabase(options: Omit<TestRunOptions, 'task'>): string {
  const env = databaseEnv(options.databaseUrl);
  const drop = options.exec(`node -e ${shellQuote(resetDatabaseScript)}`, {
    cwd: options.workdir,
    env,
  });
  if (drop.code !== 0)
    throw new Error(`не удалось пересоздать схемы базы:\n${drop.output}`);
  const migrate = options.exec('pnpm db:migrate:test', {
    cwd: options.workdir,
    env,
    timeoutSeconds: testTimeoutSeconds,
  });
  if (migrate.code !== 0)
    throw new Error(`pnpm db:migrate:test упал:\n${migrate.output}`);
  return `${drop.output}${migrate.output}`;
}

export const hiddenSuffix = '.eval';

export function hiddenTestSource(task: Task, path: string): string {
  const stored = join(task.dir, 'tests', 'files', `${path}${hiddenSuffix}`);
  return existsSync(stored) ? stored : join(task.dir, 'tests', 'files', path);
}

function placeHiddenTests(task: Task, workdir: string): () => void {
  const replaced = task.hiddenTests.map((path) => {
    const target = join(workdir, path);
    const original = existsSync(target) ? readFileSync(target) : undefined;
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, readFileSync(hiddenTestSource(task, path)));
    return { target, original };
  });
  return () => {
    for (const { target, original } of replaced) {
      if (original === undefined) rmSync(target, { force: true });
      else writeFileSync(target, original);
    }
  };
}

export function runHiddenTests(options: TestRunOptions): TestRun {
  const resetLog = resetDatabase(options);
  const restore = placeHiddenTests(options.task, options.workdir);
  try {
    const result = options.exec(
      `bash ${shellQuote(join(options.task.dir, 'tests', 'test.sh'))}`,
      {
        cwd: options.workdir,
        env: {
          ...databaseEnv(options.databaseUrl),
          EVAL_TASK_DIR: options.task.dir,
        },
        timeoutSeconds: testTimeoutSeconds,
      },
    );
    return {
      summary: parseTestSummary(result.output, result.code),
      log: `${resetLog}${result.output}`,
    };
  } finally {
    restore();
  }
}

export function runP2P(
  options: TestRunOptions & { readonly baseRef: string },
): TestRun {
  const resetLog = resetDatabase(options);
  const files = options.task.p2p ?? [];
  let restoreLog = '';
  if (files.length > 0) {
    const restore = options.exec(
      `git checkout ${shellQuote(options.baseRef)} -- ${files.map((file) => shellQuote(file)).join(' ')}`,
      {
        cwd: options.workdir,
      },
    );
    if (restore.code !== 0)
      throw new Error(
        `не удалось взять тесты P2P из ${options.baseRef}:\n${restore.output}`,
      );
    restoreLog = restore.output;
  }
  const result = options.exec('pnpm test --continue', {
    cwd: options.workdir,
    env: databaseEnv(options.databaseUrl),
    timeoutSeconds: testTimeoutSeconds,
  });
  return {
    summary: parseTestSummary(result.output, result.code),
    log: `${resetLog}${restoreLog}${result.output}`,
  };
}
