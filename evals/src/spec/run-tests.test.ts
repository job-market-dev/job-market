import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { parseTestSummary, runHiddenTests, runP2P } from '../run-tests.ts';
import type { Exec } from '../shell.ts';
import type { Task } from '../task.ts';

const databaseUrl = 'postgres://eval@localhost:5433/eval';
const hiddenPath = 'packages/api-boards/src/eval-hidden-schedule.test.ts';
const passingOutput = 'ℹ tests 4\nℹ pass 4\nℹ fail 0\n';

function makeTask(p2p: readonly string[] | null = null): Task {
  const dir = mkdtempSync(join(tmpdir(), 'evals-run-task-'));
  mkdirSync(join(dir, 'tests', 'files', 'packages', 'api-boards', 'src'), {
    recursive: true,
  });
  writeFileSync(join(dir, 'tests', 'files', hiddenPath), 'hidden test');
  writeFileSync(join(dir, 'tests', 'test.sh'), '');
  return {
    id: '112',
    issue: 83,
    title: 'Задача',
    baseSha: 'a'.repeat(40),
    referenceSha: 'b'.repeat(40),
    timeoutMinutes: 45,
    hiddenTests: [hiddenPath],
    p2p,
    instruction: '# Задача\n',
    dir,
  };
}

type Call = {
  readonly command: string;
  readonly cwd: string;
  readonly env: Record<string, string> | undefined;
};

function recordingExec(
  onCommand: (command: string) => string = () => passingOutput,
): { exec: Exec; calls: Call[] } {
  const calls: Call[] = [];
  const exec: Exec = (command, options) => {
    calls.push({ command, cwd: options.cwd, env: options.env });
    return { code: 0, output: onCommand(command), seconds: 0 };
  };
  return { exec, calls };
}

const failingMigrationExec: Exec = (command) => ({
  code: command.includes('migrate') ? 1 : 0,
  output: 'boom',
  seconds: 0,
});

describe('parseTestSummary', () => {
  test('sums the totals of every node --test run', () => {
    const output = `web:test: ${passingOutput}geo:test: ℹ tests 3\ngeo:test: ℹ pass 2\ngeo:test: ℹ fail 1\n`;
    assert.deepEqual(parseTestSummary(output, 1), {
      ok: false,
      passed: 6,
      failed: 1,
      total: 7,
    });
  });

  test('a run without tests is not ok even with code 0', () => {
    assert.deepEqual(parseTestSummary('nothing ran', 0), {
      ok: false,
      passed: 0,
      failed: 0,
      total: 0,
    });
  });
});

describe('runHiddenTests', () => {
  test('recreates the schemas and migrates before test.sh, with the database in env', () => {
    const task = makeTask();
    const workdir = mkdtempSync(join(tmpdir(), 'evals-run-work-'));
    const { exec, calls } = recordingExec();
    const run = runHiddenTests({ task, workdir, exec, databaseUrl });

    assert.equal(calls.length, 3);
    assert.match(
      calls[0]?.command ?? '',
      /^node -e .*DROP SCHEMA %I CASCADE.*CREATE SCHEMA public/su,
    );
    assert.equal(calls[1]?.command, 'pnpm db:migrate:test');
    assert.equal(
      calls[2]?.command,
      `bash '${join(task.dir, 'tests', 'test.sh')}'`,
    );
    assert.ok(calls.every((call) => call.cwd === workdir));
    assert.deepEqual(
      calls.map((call) => call.env?.['DATABASE_URL']),
      [databaseUrl, databaseUrl, databaseUrl],
    );
    assert.deepEqual(
      calls.map((call) => call.env?.['EVAL_TASK_DIR']),
      [undefined, undefined, task.dir],
    );
    assert.deepEqual(run.summary, { ok: true, passed: 4, failed: 0, total: 4 });
  });

  test("the agent's file at the hidden test path is replaced during the run and restored after", () => {
    const task = makeTask();
    const workdir = mkdtempSync(join(tmpdir(), 'evals-run-work-'));
    const target = join(workdir, hiddenPath);
    mkdirSync(join(workdir, 'packages', 'api-boards', 'src'), {
      recursive: true,
    });
    writeFileSync(target, 'agent file');
    let seen = '';
    const { exec } = recordingExec((command) => {
      if (command.startsWith('bash')) seen = readFileSync(target, 'utf8');
      return passingOutput;
    });
    runHiddenTests({ task, workdir, exec, databaseUrl });

    assert.equal(seen, 'hidden test');
    assert.equal(readFileSync(target, 'utf8'), 'agent file');
  });

  test('a hidden test the agent did not have is removed after the run', () => {
    const task = makeTask();
    const workdir = mkdtempSync(join(tmpdir(), 'evals-run-work-'));
    runHiddenTests({ task, workdir, exec: recordingExec().exec, databaseUrl });
    assert.equal(existsSync(join(workdir, hiddenPath)), false);
  });

  test('a failed migration stops the run', () => {
    const task = makeTask();
    const workdir = mkdtempSync(join(tmpdir(), 'evals-run-work-'));
    assert.throws(
      () =>
        runHiddenTests({
          task,
          workdir,
          exec: failingMigrationExec,
          databaseUrl,
        }),
      /db:migrate:test упал/u,
    );
  });
});

describe('runP2P', () => {
  test('takes the P2P files from baseRef, then runs pnpm test across the repository', () => {
    const task = makeTask([
      'packages/geo/src/place.test.ts',
      'apps/web/src/runtime.test.ts',
    ]);
    const workdir = mkdtempSync(join(tmpdir(), 'evals-run-work-'));
    const { exec, calls } = recordingExec();
    const run = runP2P({
      task,
      workdir,
      exec,
      databaseUrl,
      baseRef: 'base-ref',
    });

    assert.deepEqual(
      calls.slice(1).map((call) => call.command),
      [
        'pnpm db:migrate:test',
        "git checkout 'base-ref' -- 'packages/geo/src/place.test.ts' 'apps/web/src/runtime.test.ts'",
        'pnpm test --continue',
      ],
    );
    assert.equal(run.summary.ok, true);
  });
});
