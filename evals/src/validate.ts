import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import {
  defaultDatabaseUrl,
  hiddenTestSource,
  runHiddenTests,
  runP2P,
} from './run-tests.ts';
import type { TestRun } from './run-tests.ts';
import { execLocal, repoDir, tail } from './shell.ts';
import type { Exec } from './shell.ts';
import { loadTask, writeTaskFields } from './task.ts';
import type { Task } from './task.ts';

export const referenceRuns = 3;

export type Validation =
  | { readonly ok: true; readonly p2p: readonly string[] }
  | { readonly ok: false; readonly reason: string };

export type ValidationContext = {
  readonly exec: Exec;
  readonly referenceDir: string;
  readonly baseDir: string;
  readonly databaseUrl: string;
  readonly report: (line: string) => void;
};

export type ImportedName = {
  readonly name: string;
  readonly specifier: string;
};

const importStatement =
  /\bimport\s+(?:type\s+)?([\w$]+\s*,\s*)?\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/gu;

export function importedNames(source: string): ImportedName[] {
  return [...source.matchAll(importStatement)].flatMap((match) => {
    const specifier = match[3] ?? '';
    return (match[2] ?? '')
      .split(',')
      .map(
        (item) =>
          item
            .trim()
            .replace(/^type\s+/u, '')
            .split(/\s+as\s+/u)[0]
            ?.trim() ?? '',
      )
      .filter((name) => name !== '')
      .map((name) => ({ name, specifier }));
  });
}

function isWorkingCopyModule(specifier: string): boolean {
  return (
    (specifier.startsWith('.') || specifier.startsWith('@job-market/')) &&
    !specifier.includes('eval-hidden')
  );
}

function isHarnessFile(path: string): boolean {
  return basename(path).startsWith('eval-hidden-harness');
}

function mentions(text: string, name: string): boolean {
  return new RegExp(
    String.raw`(?<![\w$])${name.replaceAll('$', String.raw`\$`)}(?![\w$])`,
    'u',
  ).test(text);
}

export function unnamedImports(
  task: Task,
  readHiddenTest: (path: string) => string,
): string[] {
  return task.hiddenTests
    .filter((path) => /\.[cm]?tsx?$/u.test(path) && !isHarnessFile(path))
    .flatMap((path) =>
      importedNames(readHiddenTest(path))
        .filter(
          ({ specifier, name }) =>
            isWorkingCopyModule(specifier) && !mentions(task.instruction, name),
        )
        .map(
          ({ name, specifier }) =>
            `${path}: имя ${name} из ${specifier} не названо в instruction.md`,
        ),
    );
}

export function p2pFiles(
  baseTestFiles: readonly string[],
  changedByReference: readonly string[],
): string[] {
  const changed = new Set(changedByReference);
  return baseTestFiles
    .filter((path) => path.endsWith('.test.ts') && !changed.has(path))
    .toSorted();
}

function failedTests(run: TestRun): string {
  const failures = run.log
    .split('\n')
    .filter((line) => line.trimStart().startsWith('✖'));
  return failures.length > 0 ? failures.join('\n') : tail(run.log, 40);
}

function lines(output: string): string[] {
  return output
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

function install(context: ValidationContext, dir: string): string | undefined {
  const result = context.exec('pnpm install --frozen-lockfile', {
    cwd: dir,
    timeoutSeconds: 1800,
  });
  return result.code === 0
    ? undefined
    : `pnpm install в ${dir} упал:\n${tail(result.output, 40)}`;
}

function checkHiddenTests(
  task: Task,
  context: ValidationContext,
): string | undefined {
  const options = {
    task,
    exec: context.exec,
    databaseUrl: context.databaseUrl,
  };
  for (let attempt = 1; attempt <= referenceRuns; attempt += 1) {
    const run = runHiddenTests({ ...options, workdir: context.referenceDir });
    context.report(
      `эталон, запуск ${attempt}: ${run.summary.passed}/${run.summary.total}`,
    );
    if (!run.summary.ok) {
      return `задача не годится: эталон не прошёл скрытые тесты в запуске ${attempt} из ${referenceRuns}\n${failedTests(run)}`;
    }
  }
  const base = runHiddenTests({ ...options, workdir: context.baseDir });
  context.report(`base: ${base.summary.passed}/${base.summary.total}`);
  if (base.summary.ok)
    return 'задача не годится: base без правок проходит все скрытые тесты';
  return undefined;
}

function checkP2P(task: Task, context: ValidationContext): Validation {
  const listed = context.exec("git ls-files -- '*.test.ts'", {
    cwd: context.baseDir,
  });
  // Без --no-renames переложенный тест виден только под новым путём, и старый путь попадает в P2P.
  const diff = context.exec(
    `git diff --no-renames --name-only ${task.baseSha} ${task.referenceSha}`,
    { cwd: context.referenceDir },
  );
  if (listed.code !== 0 || diff.code !== 0)
    return {
      ok: false,
      reason: `git не ответил:\n${listed.output}${diff.output}`,
    };
  const p2p = p2pFiles(lines(listed.output), lines(diff.output));
  const withP2P = { ...task, p2p };
  for (const [name, workdir] of [
    ['эталон', context.referenceDir],
    ['base', context.baseDir],
  ] as const) {
    const run = runP2P({
      task: withP2P,
      workdir,
      exec: context.exec,
      databaseUrl: context.databaseUrl,
      baseRef: task.baseSha,
    });
    context.report(
      `pnpm test, ${name}: ${run.summary.passed}/${run.summary.total}`,
    );
    if (!run.summary.ok)
      return {
        ok: false,
        reason: `задача не годится: pnpm test не проходит на ${name}\n${failedTests(run)}`,
      };
  }
  return { ok: true, p2p };
}

export function validateTask(
  task: Task,
  context: ValidationContext,
): Validation {
  const unnamed = unnamedImports(task, (path) =>
    readFileSync(hiddenTestSource(task, path), 'utf8'),
  );
  if (unnamed.length > 0) {
    return {
      ok: false,
      reason: `скрытые тесты импортируют имена, которых нет в instruction.md:\n${unnamed.join('\n')}`,
    };
  }
  const installError =
    install(context, context.referenceDir) ?? install(context, context.baseDir);
  if (installError !== undefined) return { ok: false, reason: installError };
  try {
    const hiddenError = checkHiddenTests(task, context);
    if (hiddenError !== undefined) return { ok: false, reason: hiddenError };
    return checkP2P(task, context);
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? tail(error.message, 60) : String(error),
    };
  }
}

function addWorktree(root: string, name: string, sha: string): string {
  const dir = join(root, name);
  const result = execLocal(`git worktree add --detach ${dir} ${sha}`, {
    cwd: repoDir,
  });
  if (result.code !== 0)
    throw new Error(`git worktree add ${sha}: ${result.output}`);
  return dir;
}

function validateById(id: string, databaseUrl: string): boolean {
  const task = loadTask(id);
  const root = mkdtempSync(join(tmpdir(), `evals-validate-${id}-`));
  const report = (line: string) => {
    console.log(`[${id}] ${line}`);
  };
  try {
    const context = {
      exec: execLocal,
      referenceDir: addWorktree(root, 'reference', task.referenceSha),
      baseDir: addWorktree(root, 'base', task.baseSha),
      databaseUrl,
      report,
    };
    const result = validateTask(task, context);
    if (!result.ok) {
      console.error(`[${id}] ${result.reason}`);
      return false;
    }
    writeTaskFields(task.dir, { ...task, p2p: result.p2p });
    report(`принята, p2p: ${result.p2p.length} файлов`);
    return true;
  } finally {
    for (const name of ['reference', 'base'])
      execLocal(`git worktree remove --force ${join(root, name)}`, {
        cwd: repoDir,
      });
    rmSync(root, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const ids = process.argv.slice(2);
  if (ids.length === 0) {
    console.error('использование: node evals/src/validate.ts <id задачи...>');
    process.exit(2);
  }
  const databaseUrl = process.env['EVAL_DATABASE_URL'] ?? defaultDatabaseUrl;
  const failed = ids.filter((id) => !validateById(id, databaseUrl));
  if (failed.length > 0) {
    console.error(`не приняты: ${failed.join(', ')}`);
    process.exit(1);
  }
}
