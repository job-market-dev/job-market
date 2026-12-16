import { git } from '../shell.ts';
import type { TrialResult } from '../types.ts';
import { clip, compactTranscript, type LogEntry } from './transcript.ts';

export type TrialRef = {
  readonly ref: string;
  readonly sha: string;
  readonly task: string;
  readonly config: string;
  readonly repeat: number;
};

export type FileStatus = 'added' | 'deleted' | 'modified' | 'binary';

export type FileDiff = {
  readonly path: string;
  readonly status: FileStatus;
  readonly patch: string;
  readonly before: string | null;
  readonly after: string | null;
  readonly tooBig: boolean;
};

export type JudgeFile = {
  readonly name: string;
  readonly text: string;
};

export type TrialDetail = {
  readonly id: string;
  readonly diffs: {
    readonly base: readonly FileDiff[];
    readonly reference: readonly FileDiff[];
  };
  readonly log: readonly LogEntry[];
  readonly testsLog: string;
  readonly checksLog: string;
  readonly prompt: string;
  readonly judgeFiles: readonly JudgeFile[];
};

const maxFileLength = 400_000;
const maxLogLength = 300_000;
const evalDir = '.eval';

export function trialRefs(repo: string, runId: string): readonly TrialRef[] {
  const prefix = `refs/evals/${runId}/`;
  return git(repo, [
    'for-each-ref',
    '--format=%(refname) %(objectname)',
    prefix,
  ])
    .split('\n')
    .filter((line) => line !== '')
    .flatMap((line) => {
      const [ref = '', sha = ''] = line.split(' ');
      const parts = ref.slice(prefix.length).split('/');
      const [task, config, repeat] = parts;
      if (parts.length !== 3 || task === undefined || config === undefined) {
        return [];
      }
      return [{ ref, sha, task, config, repeat: Number(repeat) }];
    })
    .toSorted(
      (a, b) =>
        a.task.localeCompare(b.task, 'ru', { numeric: true }) ||
        a.config.localeCompare(b.config) ||
        a.repeat - b.repeat,
    );
}

export function hasCommit(repo: string, sha: string): boolean {
  try {
    git(repo, ['cat-file', '-e', `${sha}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

export function fileAt(repo: string, sha: string, path: string): string | null {
  try {
    return git(repo, ['show', `${sha}:${path}`]);
  } catch {
    return null;
  }
}

function viewableText(repo: string, sha: string, path: string): string | null {
  const text = fileAt(repo, sha, path);
  if (text === null || text.length > maxFileLength) {
    return null;
  }
  return text;
}

function literal(path: string): string {
  return `:(literal)${path}`;
}

export function changedPaths(
  repo: string,
  from: string,
  to: string,
): readonly string[] {
  return git(repo, [
    'diff',
    '--name-only',
    '-z',
    '--no-renames',
    from,
    to,
    '--',
    '.',
    `:(exclude)${evalDir}`,
  ])
    .split('\0')
    .filter((path) => path !== '');
}

function fileStatus(
  patch: string,
  before: boolean,
  after: boolean,
): FileStatus {
  if (/^Binary files /mu.test(patch)) {
    return 'binary';
  }
  if (!before) {
    return 'added';
  }
  return after ? 'modified' : 'deleted';
}

function fileDiff(
  repo: string,
  from: string,
  to: string,
  path: string,
): FileDiff | undefined {
  const patch = git(repo, [
    'diff',
    '--no-color',
    '--no-ext-diff',
    '--no-renames',
    '-U3',
    from,
    to,
    '--',
    literal(path),
  ]);
  if (patch === '') {
    return undefined;
  }
  const before = fileAt(repo, from, path);
  const after = fileAt(repo, to, path);
  const status = fileStatus(patch, before !== null, after !== null);
  const tooBig =
    (before?.length ?? 0) > maxFileLength ||
    (after?.length ?? 0) > maxFileLength;
  const viewable = status !== 'binary' && !tooBig;
  return {
    path,
    status,
    patch: clip(patch, maxFileLength),
    before: viewable ? viewableText(repo, from, path) : null,
    after: viewable ? viewableText(repo, to, path) : null,
    tooBig,
  };
}

export function diffFiles(
  repo: string,
  from: string,
  to: string,
  paths: readonly string[],
): readonly FileDiff[] {
  return [...new Set(paths)]
    .toSorted()
    .flatMap((path) => fileDiff(repo, from, to, path) ?? []);
}

export function referencePaths(
  repo: string,
  layered: string,
  trial: string,
  result: Pick<TrialResult, 'base_sha' | 'reference_sha'>,
): readonly string[] {
  return [
    ...changedPaths(repo, layered, trial),
    ...changedPaths(repo, result.base_sha, result.reference_sha),
  ];
}

function judgeFiles(repo: string, sha: string): readonly JudgeFile[] {
  let names: string[];
  try {
    names = git(repo, ['ls-tree', '--name-only', `${sha}:${evalDir}/judge`])
      .split('\n')
      .filter((name) => name.endsWith('.json'));
  } catch {
    return [];
  }
  return names.map((name) => ({
    name,
    text: clip(
      fileAt(repo, sha, `${evalDir}/judge/${name}`) ?? '',
      maxLogLength,
    ),
  }));
}

function evalText(repo: string, sha: string, name: string): string {
  const text = fileAt(repo, sha, `${evalDir}/${name}`) ?? '';
  return text.length > maxLogLength
    ? `… начало обрезано, всего ${text.length} символов\n${text.slice(-maxLogLength)}`
    : text;
}

function isTrialResult(value: unknown): value is TrialResult {
  return (
    typeof value === 'object' &&
    value !== null &&
    'run_id' in value &&
    typeof value.run_id === 'string' &&
    'verdict' in value &&
    typeof value.verdict === 'string'
  );
}

export function readResult(repo: string, sha: string): TrialResult | null {
  const text = fileAt(repo, sha, `${evalDir}/result.json`);
  if (text === null) {
    return null;
  }
  const parsed: unknown = JSON.parse(text);
  return isTrialResult(parsed) ? parsed : null;
}

export function trialDetail(
  repo: string,
  id: string,
  sha: string,
  result: TrialResult,
): TrialDetail {
  const layered = `${sha}^`;
  return {
    id,
    diffs: {
      base: diffFiles(repo, layered, sha, changedPaths(repo, layered, sha)),
      reference: diffFiles(
        repo,
        result.reference_sha,
        sha,
        referencePaths(repo, layered, sha, result),
      ),
    },
    log: compactTranscript(
      fileAt(repo, sha, `${evalDir}/transcript.jsonl`) ?? '',
    ),
    testsLog: evalText(repo, sha, 'tests.log'),
    checksLog: evalText(repo, sha, 'checks.log'),
    prompt: evalText(repo, sha, 'prompt.md'),
    judgeFiles: judgeFiles(repo, sha),
  };
}
