import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export function run(cwd: string, args: readonly string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 't',
      GIT_AUTHOR_EMAIL: 't@t',
      GIT_COMMITTER_NAME: 't',
      GIT_COMMITTER_EMAIL: 't@t',
    },
  }).trim();
}

export function writeFiles(
  dir: string,
  files: Readonly<Record<string, string>>,
): void {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
}

export function repoWithCommit(files: Readonly<Record<string, string>>): {
  readonly dir: string;
  readonly sha: string;
} {
  const dir = mkdtempSync(join(tmpdir(), 'eval-fixture-'));
  run(dir, ['init', '-q', '-b', 'main']);
  writeFiles(dir, files);
  run(dir, ['add', '-A']);
  run(dir, ['commit', '-q', '-m', 'base']);
  return { dir, sha: run(dir, ['rev-parse', 'HEAD']) };
}
