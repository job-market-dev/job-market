import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  changedPaths,
  fileSnapshots,
  gitReader,
  maxSnapshotChars,
} from '../snapshot.ts';
import { repoWithCommit, run, writeFiles } from './git-fixture.test-utils.ts';

describe('fileSnapshots', () => {
  test('changed, added and deleted files keep full text before and after', () => {
    const repo = repoWithCommit({ 'a.ts': 'a1\n', 'gone.ts': 'x\n' });
    writeFiles(repo.dir, { 'a.ts': 'a2\n', 'new.ts': 'n\n' });
    run(repo.dir, ['rm', '-q', 'gone.ts']);
    run(repo.dir, ['add', '-A']);
    run(repo.dir, ['commit', '-q', '-m', 'next']);
    const head = run(repo.dir, ['rev-parse', 'HEAD']);
    const snapshots = fileSnapshots({
      read: gitReader(repo.dir),
      before: repo.sha,
      after: head,
      paths: changedPaths(repo.dir, repo.sha, head),
    });
    assert.deepEqual(snapshots, [
      { path: 'a.ts', before: 'a1\n', after: 'a2\n', skipped: null },
      { path: 'gone.ts', before: 'x\n', after: null, skipped: null },
      { path: 'new.ts', before: null, after: 'n\n', skipped: null },
    ]);
  });

  test('the staged tree is read with an empty revision', () => {
    const repo = repoWithCommit({ 'a.ts': 'a1\n' });
    writeFiles(repo.dir, { 'a.ts': 'staged\n' });
    run(repo.dir, ['add', '-A']);
    const [snapshot] = fileSnapshots({
      read: gitReader(repo.dir),
      before: repo.sha,
      after: '',
      paths: changedPaths(repo.dir, repo.sha, null),
    });
    assert.equal(snapshot?.after, 'staged\n');
  });

  test('binary and huge files are marked and carry no text', () => {
    const texts: Record<string, string> = {
      'logo.png': 'PNG\u0000data',
      'pnpm-lock.yaml': 'x'.repeat(maxSnapshotChars + 1),
    };
    const snapshots = fileSnapshots({
      read: (revision, path) =>
        revision === 'after' ? (texts[path] ?? null) : null,
      before: 'before',
      after: 'after',
      paths: Object.keys(texts),
    });
    assert.deepEqual(
      snapshots.map(({ path, after, skipped }) => ({ path, after, skipped })),
      [
        { path: 'logo.png', after: null, skipped: 'binary' },
        { path: 'pnpm-lock.yaml', after: null, skipped: 'large' },
      ],
    );
  });
});
