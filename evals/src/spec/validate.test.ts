import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';

import type { Exec } from '../shell.ts';
import type { Task } from '../task.ts';
import {
  importedNames,
  p2pFiles,
  unnamedImports,
  validateTask,
} from '../validate.ts';

const hiddenPath = 'packages/api-boards/src/eval-hidden-schedule.test.ts';

function makeTask(instruction: string, source: string): Task {
  const dir = mkdtempSync(join(tmpdir(), 'evals-validate-task-'));
  const file = join(dir, 'tests', 'files', hiddenPath);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, source);
  writeFileSync(join(dir, 'tests', 'test.sh'), '');
  return {
    id: '112',
    issue: 83,
    title: 'Задача',
    baseSha: 'a'.repeat(40),
    referenceSha: 'b'.repeat(40),
    timeoutMinutes: 45,
    hiddenTests: [hiddenPath],
    p2p: null,
    instruction,
    dir,
  };
}

const schedulerTest = [
  "import assert from 'node:assert/strict';",
  "import { Db } from '@job-market/database';",
  "import { Effect } from 'effect';",
  "import { claimDueBoards, type BoardPoll } from './index.ts';",
  "import { cronRoute } from './eval-hidden-harness.ts';",
].join('\n');

const instruction =
  '`claimDueBoards` берёт доски через `Db`, итог — `BoardPoll`.';

describe('names imported by hidden tests (П3)', () => {
  test('reads named imports with their modules', () => {
    assert.deepEqual(
      importedNames("import { a, type B, c as d } from './x.ts';"),
      [
        { name: 'a', specifier: './x.ts' },
        { name: 'B', specifier: './x.ts' },
        { name: 'c', specifier: './x.ts' },
      ],
    );
  });

  test('names from the working copy that the issue names pass, libraries and the harness are skipped', () => {
    const harnessPath = 'apps/web/src/eval-hidden-harness.ts';
    const task = {
      ...makeTask(instruction, schedulerTest),
      hiddenTests: [hiddenPath, harnessPath],
    };
    const read = (path: string) =>
      path === harnessPath
        ? "import { sql } from '@job-market/database';"
        : schedulerTest;
    assert.deepEqual(unnamedImports(task, read), []);
  });

  test('a name the issue does not give is an error with the name and the test file', () => {
    const source =
      "import { saveVacancyAndLinkRawJob } from './raw-job-parsing.ts';";
    const task = makeTask(instruction, source);
    assert.deepEqual(
      unnamedImports(task, () => source),
      [
        `${hiddenPath}: имя saveVacancyAndLinkRawJob из ./raw-job-parsing.ts не названо в instruction.md`,
      ],
    );
  });

  test('a name is matched as a whole word', () => {
    const source = "import { claimDue } from './index.ts';";
    assert.equal(
      unnamedImports(makeTask(instruction, source), () => source).length,
      1,
    );
  });
});

describe('p2pFiles (П4)', () => {
  test('test files of base without the ones the reference changes', () => {
    const baseTests = [
      'packages/geo/src/place.test.ts',
      'packages/api-boards/src/board-pipeline.test.ts',
      'packages/geo/src/fixtures.ts',
    ];
    const changed = [
      'packages/api-boards/src/board-pipeline.test.ts',
      'packages/api-boards/src/board-pipeline.ts',
    ];
    assert.deepEqual(p2pFiles(baseTests, changed), [
      'packages/geo/src/place.test.ts',
    ]);
  });
});

function scriptedExec(hiddenRuns: readonly boolean[]): Exec {
  let run = 0;
  return (command) => {
    if (command.startsWith('bash')) {
      const passed = hiddenRuns[run] ?? false;
      run += 1;
      return {
        code: passed ? 0 : 1,
        output: passed
          ? 'ℹ tests 1\nℹ pass 1\nℹ fail 0'
          : '✖ polls due boards\nℹ tests 1\nℹ pass 0\nℹ fail 1',
        seconds: 0,
      };
    }
    if (command.startsWith('git ls-files'))
      return {
        code: 0,
        output:
          'packages/geo/src/place.test.ts\npackages/api-boards/src/board-pipeline.test.ts\n',
        seconds: 0,
      };
    if (command.startsWith('git diff --no-renames'))
      return {
        code: 0,
        output: 'packages/api-boards/src/board-pipeline.test.ts\n',
        seconds: 0,
      };
    if (command.startsWith('pnpm test'))
      return { code: 0, output: 'ℹ tests 10\nℹ pass 10\nℹ fail 0', seconds: 0 };
    return { code: 0, output: '', seconds: 0 };
  };
}

const reported: string[] = [];

function contextWith(exec: Exec) {
  return {
    exec,
    referenceDir: mkdtempSync(join(tmpdir(), 'evals-validate-reference-')),
    baseDir: mkdtempSync(join(tmpdir(), 'evals-validate-base-')),
    databaseUrl: 'postgres://eval@localhost:5433/eval',
    report: (line: string) => {
      reported.push(line);
    },
  };
}

describe('validateTask (П2)', () => {
  test('the reference passes 3 of 3 and base fails: accepted with p2p', () => {
    const task = makeTask(instruction, schedulerTest);
    const result = validateTask(
      task,
      contextWith(scriptedExec([true, true, true, false])),
    );
    assert.deepEqual(result, {
      ok: true,
      p2p: ['packages/geo/src/place.test.ts'],
    });
  });

  test('the reference passes 2 of 3: the task does not fit and the failed test is printed', () => {
    const task = makeTask(instruction, schedulerTest);
    const result = validateTask(
      task,
      contextWith(scriptedExec([true, false, true, false])),
    );
    assert.equal(result.ok, false);
    assert.match(
      result.reason,
      /не годится: эталон не прошёл скрытые тесты в запуске 2 из 3\n✖ polls due boards/u,
    );
  });

  test('base passes the hidden tests: the task does not fit', () => {
    const task = makeTask(instruction, schedulerTest);
    const result = validateTask(
      task,
      contextWith(scriptedExec([true, true, true, true])),
    );
    assert.deepEqual(result, {
      ok: false,
      reason: 'задача не годится: base без правок проходит все скрытые тесты',
    });
  });

  test('an unnamed import refuses before any command runs', () => {
    const source =
      "import { saveVacancyAndLinkRawJob } from './raw-job-parsing.ts';";
    const commands: string[] = [];
    const exec: Exec = (command) => {
      commands.push(command);
      return { code: 0, output: '', seconds: 0 };
    };
    const result = validateTask(
      makeTask(instruction, source),
      contextWith(exec),
    );
    assert.equal(result.ok, false);
    assert.match(result.reason, /saveVacancyAndLinkRawJob/u);
    assert.deepEqual(commands, []);
  });
});
