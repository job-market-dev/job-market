import { execFileSync } from 'node:child_process';
import {
  existsSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { parseArgs } from 'node:util';

import { hasKeys, readJsonFile } from './json.ts';
import { repoDir } from './shell.ts';
import type { TrialResult } from './types.ts';

const evalFiles = [
  'result.json',
  'transcript.jsonl',
  'tests.log',
  'checks.log',
  'prompt.md',
  'agent-stderr.log',
];

export function maskSecrets(text: string, secrets: readonly string[]): string {
  return secrets
    .filter((secret) => secret.length >= 8)
    .reduce((masked, secret) => masked.replaceAll(secret, '***'), text);
}

function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}

export function maskDirectory(dir: string, secrets: readonly string[]): number {
  let changed = 0;
  for (const file of filesUnder(dir)) {
    if (statSync(file).size > 200 * 1024 * 1024) continue;
    const text = readFileSync(file, 'utf8');
    const masked = maskSecrets(text, secrets);
    if (masked !== text) {
      writeFileSync(file, masked);
      changed += 1;
    }
  }
  return changed;
}

type Git = (args: readonly string[], input?: string) => string;

function gitWithIndex(repo: string, index: string): Git {
  return (args, input) =>
    execFileSync('git', args, {
      cwd: repo,
      encoding: 'utf8',
      input,
      maxBuffer: 1024 * 1024 * 1024,
      env: {
        ...process.env,
        GIT_INDEX_FILE: index,
        GIT_AUTHOR_NAME: 'eval',
        GIT_AUTHOR_EMAIL: 'eval@localhost',
        GIT_COMMITTER_NAME: 'eval',
        GIT_COMMITTER_EMAIL: 'eval@localhost',
      },
    });
}

const workflowsDir = '.github/workflows';

export function commitOnto(options: {
  readonly repo: string;
  readonly parent: string;
  readonly message: string;
  readonly patch: string;
  readonly extra?: Readonly<Record<string, string>>;
  readonly workflowsFrom?: string | null;
}): string {
  const index = join(tmpdir(), `eval-index-${process.pid}-${Date.now()}`);
  const run = gitWithIndex(options.repo, index);
  try {
    run(['read-tree', options.parent]);
    if (options.patch.trim() !== '')
      run(
        [
          'apply',
          '--cached',
          '--binary',
          '--whitespace=nowarn',
          `--exclude=${workflowsDir}/*`,
        ],
        options.patch,
      );
    for (const [path, content] of Object.entries(options.extra ?? {})) {
      const blob = run(['hash-object', '-w', '--stdin'], content).trim();
      run(['update-index', '--add', '--cacheinfo', `100644,${blob},${path}`]);
    }
    if (options.workflowsFrom !== undefined && options.workflowsFrom !== null) {
      run([
        'rm',
        '-r',
        '-f',
        '--cached',
        '-q',
        '--ignore-unmatch',
        workflowsDir,
      ]);
      run([
        'read-tree',
        `--prefix=${workflowsDir}/`,
        `${options.workflowsFrom}:${workflowsDir}`,
      ]);
    }
    const tree = run(['write-tree']).trim();
    return run([
      'commit-tree',
      tree,
      '-p',
      options.parent,
      '-m',
      options.message,
    ]).trim();
  } finally {
    rmSync(index, { force: true });
  }
}

function read(dir: string, name: string): string {
  const path = join(dir, name);
  return existsSync(path) ? readFileSync(path, 'utf8') : '';
}

export function evalTree(dir: string): Record<string, string> {
  const extra: Record<string, string> = {};
  for (const name of evalFiles) {
    const content = read(dir, name);
    if (content !== '') extra[`.eval/${name}`] = content;
  }
  for (const file of filesUnder(join(dir, 'judge')))
    extra[`.eval/judge/${relative(join(dir, 'judge'), file)}`] = readFileSync(
      file,
      'utf8',
    );
  if (read(dir, 'layer-conflicts.txt') !== '')
    extra['.eval/layer-conflicts.txt'] = read(dir, 'layer-conflicts.txt');
  return extra;
}

export function refName(
  result: Pick<TrialResult, 'run_id' | 'task' | 'config' | 'repeat'>,
): string {
  return `refs/evals/${result.run_id}/${result.task}/${result.config}/${result.repeat}`;
}

function isStoredResult(value: unknown): value is TrialResult {
  return hasKeys(value, [
    'run_id',
    'task',
    'config',
    'repeat',
    'base_sha',
    'verdict',
    'layer_conflicts',
  ]);
}

export function storeTrial(
  repo: string,
  dir: string,
  workflowsFrom: string | null = null,
): { ref: string; commit: string } | null {
  const result = readJsonFile(join(dir, 'result.json'), isStoredResult);
  if (result === null) return null;
  const configured = commitOnto({
    repo,
    parent: result.base_sha,
    message: `eval: рабочая копия ${result.task} × ${result.config}`,
    patch: read(dir, 'overlay.diff'),
    workflowsFrom,
  });
  const conflicts = result.layer_conflicts.join('\n');
  if (conflicts !== '')
    writeFileSync(join(dir, 'layer-conflicts.txt'), `${conflicts}\n`);
  const commit = commitOnto({
    repo,
    parent: configured,
    message: `eval: ${result.task} × ${result.config} × ${result.repeat} — ${result.verdict}`,
    patch: read(dir, 'patch.diff'),
    extra: evalTree(dir),
    workflowsFrom,
  });
  const ref = refName(result);
  execFileSync('git', ['update-ref', ref, commit], { cwd: repo });
  return { ref, commit };
}

function main(): void {
  const { values } = parseArgs({
    options: {
      artifacts: { type: 'string' },
      push: { type: 'boolean', default: false },
      'mask-only': { type: 'string' },
      'workflows-from': { type: 'string' },
    },
  });
  const secrets = (process.env['EVAL_SECRETS'] ?? '')
    .split('\n')
    .map((value) => value.trim())
    .filter(Boolean);
  if (values['mask-only'] !== undefined) {
    console.log(
      `секреты замаскированы в ${maskDirectory(values['mask-only'], secrets)} файлах`,
    );
    return;
  }
  if (values.artifacts === undefined)
    throw new Error('нужен --artifacts или --mask-only');
  const refs: string[] = [];
  for (const name of readdirSync(values.artifacts).toSorted()) {
    const dir = join(values.artifacts, name);
    maskDirectory(dir, secrets);
    const stored = storeTrial(repoDir, dir, values['workflows-from'] ?? null);
    if (stored === null) {
      console.log(`${name}: нет result.json — пропускаю`);
      continue;
    }
    refs.push(stored.ref);
    console.log(`${stored.ref} → ${stored.commit}`);
  }
  if (values.push && refs.length > 0) {
    execFileSync(
      'git',
      ['push', '--force', 'origin', ...refs.map((ref) => `${ref}:${ref}`)],
      { cwd: repoDir, stdio: 'inherit' },
    );
  }
}

if (import.meta.main) main();
