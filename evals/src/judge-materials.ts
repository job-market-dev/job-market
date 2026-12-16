import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { compactTranscript } from './report/transcript.ts';
import { git, repoDir } from './shell.ts';
import type { Task } from './task.ts';

function write(dir: string, path: string, content: string): void {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), content);
}

function diffWithoutDeletedBodies(
  cwd: string,
  from: string,
  to: string[] = [],
): { diff: string; deleted: string[] } {
  const deleted = git(cwd, [
    'diff',
    '--name-only',
    '--diff-filter=D',
    from,
    ...to,
  ])
    .split('\n')
    .filter(Boolean);
  const diff = git(cwd, ['diff', '--diff-filter=d', from, ...to]);
  return { diff, deleted };
}

function agentLog(transcript: string): string {
  return compactTranscript(transcript)
    .map((entry) => `### ${entry.title}\n\n${entry.text}`)
    .join('\n\n');
}

export function buildMaterials(options: {
  readonly task: Task;
  readonly workdir: string;
  readonly out: string;
  readonly dir: string;
}): void {
  const { task, workdir, out, dir } = options;
  const root = git(workdir, ['rev-list', '--max-parents=0', 'HEAD']).trim();
  git(workdir, ['add', '-A']);
  const candidate = diffWithoutDeletedBodies(workdir, '--cached', [root]);
  const reference = diffWithoutDeletedBodies(repoDir, task.baseSha, [
    task.referenceSha,
  ]);
  write(dir, 'issue.md', task.instruction);
  write(dir, 'candidate.diff', candidate.diff);
  write(
    dir,
    'deleted-files.txt',
    [...candidate.deleted, '', 'Эталон удалил:', ...reference.deleted].join(
      '\n',
    ),
  );
  write(dir, 'reference.diff', reference.diff);
  write(dir, 'rules/AGENTS.md', git(repoDir, ['show', 'HEAD:AGENTS.md']));
  write(
    dir,
    'rules/review-checklist.md',
    git(repoDir, ['show', 'HEAD:.github/review-checklist.md']),
  );
  const packageAgents = git(repoDir, [
    'ls-tree',
    '-r',
    '--name-only',
    task.baseSha,
  ])
    .split('\n')
    .filter((path) => path.endsWith('/AGENTS.md'));
  for (const path of packageAgents)
    write(
      dir,
      `rules/packages/${path}`,
      git(repoDir, ['show', `${task.baseSha}:${path}`]),
    );
  write(dir, 'results.md', readFileSync(join(out, 'results.md'), 'utf8'));
  write(
    dir,
    'agent-log.md',
    agentLog(readFileSync(join(out, 'transcript.jsonl'), 'utf8')),
  );
  write(dir, 'tree-path.txt', workdir);
}
