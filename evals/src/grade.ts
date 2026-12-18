import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { parseArgs } from 'node:util';

import { isRecord, isStringArray, parseJson, readJsonFile } from './json.ts';
import { defaultDatabaseUrl, runHiddenTests, runP2P } from './run-tests.ts';
import { execLocal, git, repoDir, shellQuote, tail } from './shell.ts';
import type { Exec } from './shell.ts';
import { fileSnapshots, gitReader } from './snapshot.ts';
import { loadTask } from './task.ts';
import type { Task } from './task.ts';
import type {
  CheckStatus,
  Checks,
  EffectFinding,
  TestSummary,
} from './types.ts';

export type Grade = {
  readonly changed_files: readonly string[];
  readonly hidden_tests: TestSummary;
  readonly p2p: TestSummary;
  readonly checks: Checks;
  readonly layer_conflicts: readonly string[];
};

const astGrep = join(repoDir, 'node_modules', '.bin', 'ast-grep');

export function rootCommit(workdir: string): string {
  return (
    git(workdir, ['rev-list', '--max-parents=0', 'HEAD'])
      .trim()
      .split('\n')[0] ?? ''
  );
}

export function capturePatch(workdir: string): {
  readonly patch: string;
  readonly files: readonly string[];
} {
  const root = rootCommit(workdir);
  git(workdir, ['add', '-A']);
  const patch = git(workdir, ['diff', '--cached', '--binary', root]);
  const files = git(workdir, [
    'diff',
    '--cached',
    '--name-only',
    '--no-renames',
    root,
  ])
    .split('\n')
    .filter(Boolean);
  return { patch, files };
}

export function findingKey(
  finding: Pick<EffectFinding, 'file' | 'rule'>,
): string {
  return `${finding.file}\u0000${finding.rule}`;
}

export function newFindings(
  base: readonly EffectFinding[],
  run: readonly EffectFinding[],
): EffectFinding[] {
  const known = new Set(base.map((finding) => findingKey(finding)));
  return run.filter((finding) => !known.has(findingKey(finding)));
}

type AstGrepFinding = {
  ruleId: string;
  file: string;
  range: { start: { line: number } };
};

function isAstGrepFinding(value: unknown): value is AstGrepFinding {
  return (
    isRecord(value) &&
    typeof value['ruleId'] === 'string' &&
    typeof value['file'] === 'string' &&
    isRecord(value['range']) &&
    isRecord(value['range']['start']) &&
    typeof value['range']['start']['line'] === 'number'
  );
}

export function parseAstGrep(output: string, root: string): EffectFinding[] {
  return output
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => parseJson(line))
    .filter((finding) => isAstGrepFinding(finding))
    .map((finding) => ({
      file: relative(root, join(root, finding.file)).replace(/^\.\//u, ''),
      rule: finding.ruleId,
      line: finding.range.start.line + 1,
    }));
}

function scan(
  exec: Exec,
  root: string,
  files: readonly string[],
): { findings: EffectFinding[]; output: string } {
  if (files.length === 0) return { findings: [], output: '' };
  const quoted = files.map((file) => shellQuote(file)).join(' ');
  const result = exec(
    `${astGrep} scan -c ${join(repoDir, 'sgconfig.yml')} --json=stream ${quoted}`,
    { cwd: root },
  );
  return { findings: parseAstGrep(result.output, root), output: result.output };
}

function baseSnapshot(workdir: string, files: readonly string[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'eval-base-'));
  const root = rootCommit(workdir);
  for (const file of files) {
    const content = gitShow(workdir, root, file);
    if (content === null) continue;
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), content);
  }
  return dir;
}

function gitShow(workdir: string, ref: string, file: string): string | null {
  try {
    return git(workdir, ['show', `${ref}:${file}`]);
  } catch {
    return null;
  }
}

export function effectPatterns(
  exec: Exec,
  workdir: string,
  changed: readonly string[],
) {
  const files = changed.filter(
    (file) => /\.tsx?$/u.test(file) && readable(join(workdir, file)),
  );
  const run = scan(exec, workdir, files);
  const baseDir = baseSnapshot(workdir, files);
  const base = scan(
    exec,
    baseDir,
    files.filter((file) => readable(join(baseDir, file))),
  );
  rmSync(baseDir, { recursive: true, force: true });
  return {
    found: newFindings(base.findings, run.findings),
    output: run.output,
  };
}

function readable(path: string): boolean {
  try {
    readFileSync(path);
    return true;
  } catch {
    return false;
  }
}

function runScript(
  exec: Exec,
  workdir: string,
  script: string,
): { status: CheckStatus; output: string } {
  const pkg = parseJson(readFileSync(join(workdir, 'package.json'), 'utf8'));
  const scripts =
    isRecord(pkg) && isRecord(pkg['scripts']) ? pkg['scripts'] : {};
  if (scripts[script] === undefined)
    return { status: 'missing', output: `скрипта ${script} нет` };
  const result = exec(`pnpm ${script} --continue`, {
    cwd: workdir,
    timeoutSeconds: 1200,
  });
  return {
    status: result.code === 0 ? 'ok' : 'fail',
    output: tail(result.output, 120),
  };
}

function tests(summary: TestSummary): string {
  return `${summary.ok ? 'прошли' : 'не прошли'}: ${summary.passed} из ${summary.total}, упало ${summary.failed}`;
}

export function resultsMarkdown(result: Grade): string {
  return [
    '# Автоматические проверки',
    `- Скрытые тесты задачи: ${tests(result.hidden_tests)}`,
    `- Тесты репозитория (P2P): ${tests(result.p2p)}`,
    `- check-types: ${result.checks.types}`,
    `- lint: ${result.checks.lint}`,
    `- Новые нарушения ast-grep (правила main): ${result.checks.effect_patterns_new}`,
    ...result.checks.effect_patterns_new_findings.map(
      (finding) => `  - ${finding.file}:${finding.line} ${finding.rule}`,
    ),
    `- Изменённые файлы: ${result.changed_files.join(', ') || 'нет'}`,
  ].join('\n');
}

export function grade(options: {
  readonly task: Task;
  readonly workdir: string;
  readonly out: string;
  readonly layerPaths: readonly string[];
  readonly exec: Exec;
  readonly databaseUrl: string;
}): Grade {
  const { task, workdir, out, exec, databaseUrl } = options;
  mkdirSync(out, { recursive: true });
  const { patch, files } = capturePatch(workdir);
  writeFileSync(join(out, 'patch.diff'), patch);
  writeFileSync(
    join(out, 'files.json'),
    JSON.stringify(
      fileSnapshots({
        read: gitReader(workdir),
        before: rootCommit(workdir),
        after: '',
        paths: files,
      }),
    ),
  );
  const types = runScript(exec, workdir, 'check-types');
  const lint = runScript(exec, workdir, 'lint');
  const patterns = effectPatterns(exec, workdir, files);
  writeFileSync(
    join(out, 'checks.log'),
    [
      `## check-types: ${types.status}`,
      types.output,
      `## lint: ${lint.status}`,
      lint.output,
      '## ast-grep (правила main), новые нарушения',
      JSON.stringify(patterns.found, null, 2),
    ].join('\n\n'),
  );
  const baseRef = rootCommit(workdir);
  const hidden = runHiddenTests({ task, workdir, exec, databaseUrl });
  const p2p = runP2P({ task, workdir, exec, databaseUrl, baseRef });
  writeFileSync(
    join(out, 'tests.log'),
    [
      '## Скрытые тесты',
      tail(hidden.log, 400),
      '## P2P (pnpm test с тестами base)',
      tail(p2p.log, 400),
    ].join('\n\n'),
  );
  const layer = new Set(options.layerPaths);
  const result: Grade = {
    changed_files: files,
    hidden_tests: hidden.summary,
    p2p: p2p.summary,
    checks: {
      types: types.status,
      lint: lint.status,
      effect_patterns_new: patterns.found.length,
      effect_patterns_new_findings: patterns.found,
    },
    layer_conflicts: files.filter((file) => layer.has(file)),
  };
  writeFileSync(join(out, 'grade.json'), JSON.stringify(result, null, 2));
  writeFileSync(join(out, 'results.md'), resultsMarkdown(result));
  return result;
}

function main(): void {
  const { values } = parseArgs({
    options: {
      task: { type: 'string' },
      workdir: { type: 'string' },
      out: { type: 'string' },
    },
  });
  if (
    values.task === undefined ||
    values.workdir === undefined ||
    values.out === undefined
  ) {
    throw new Error('нужны --task, --workdir, --out');
  }
  const layerPaths =
    readJsonFile(join(values.out, 'layer.json'), isStringArray) ?? [];
  const result = grade({
    task: loadTask(values.task),
    workdir: values.workdir,
    out: values.out,
    layerPaths,
    exec: execLocal,
    databaseUrl: process.env['EVAL_DATABASE_URL'] ?? defaultDatabaseUrl,
  });
  console.log(
    `скрытые ${result.hidden_tests.passed}/${result.hidden_tests.total}, P2P ${result.p2p.passed}/${result.p2p.total}, types ${result.checks.types}, lint ${result.checks.lint}, ast-grep новых ${result.checks.effect_patterns_new}`,
  );
}

if (import.meta.main) main();
