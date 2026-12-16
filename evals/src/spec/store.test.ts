import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { capturePatch } from '../grade.ts';
import { maskSecrets, storeTrial } from '../store.ts';
import { repoWithCommit, run, writeFiles } from './git-fixture.test-utils.ts';

describe('store', () => {
  test('uncommitted and committed edits go into one commit whose grandparent is base; the token is masked', () => {
    const repo = repoWithCommit({
      'a.ts': 'base\n',
      'AGENTS.md': 'base rules\n',
    });
    const work = repoWithCommit({
      'a.ts': 'base\n',
      'AGENTS.md': 'main rules\n',
    });
    writeFiles(work.dir, { 'a.ts': 'first\n' });
    run(work.dir, ['commit', '-qam', 'agent 1']);
    writeFiles(work.dir, { 'b.ts': 'uncommitted\n' });
    const { patch, files } = capturePatch(work.dir);
    assert.deepEqual([...files].toSorted(), ['a.ts', 'b.ts']);
    const out = mkdtempSync(join(tmpdir(), 'eval-out-'));
    writeFileSync(join(out, 'patch.diff'), patch);
    writeFileSync(join(out, 'overlay.diff'), '');
    writeFileSync(
      join(out, 'transcript.jsonl'),
      maskSecrets('{"env":"CLAUDE_CODE_OAUTH_TOKEN=sk-ant-oat01-secret"}\n', [
        'sk-ant-oat01-secret',
      ]),
    );
    const result = {
      run_id: 'r1',
      task: '1',
      config: 'current',
      repeat: 1,
      base_sha: repo.sha,
      verdict: 'passed',
      layer_conflicts: [],
    };
    writeFileSync(join(out, 'result.json'), JSON.stringify(result));
    const stored = storeTrial(repo.dir, out);
    assert.ok(stored !== null);
    assert.equal(stored.ref, 'refs/evals/r1/1/current/1');
    assert.equal(run(repo.dir, ['rev-parse', `${stored.commit}~2`]), repo.sha);
    assert.equal(
      run(repo.dir, ['show', `${stored.commit}:b.ts`]),
      'uncommitted',
    );
    assert.equal(run(repo.dir, ['show', `${stored.commit}:a.ts`]), 'first');
    assert.ok(
      run(repo.dir, [
        'show',
        `${stored.commit}:.eval/transcript.jsonl`,
      ]).includes('***'),
    );
    assert.ok(
      !run(repo.dir, [
        'show',
        `${stored.commit}:.eval/transcript.jsonl`,
      ]).includes('secret'),
    );
  });

  test('workflow files are taken from the given commit so GitHub accepts the ref without the workflows permission', () => {
    const repo = repoWithCommit({
      'a.ts': 'base\n',
      '.github/workflows/ci.yml': 'old\n',
    });
    const base = repo.sha;
    writeFiles(repo.dir, { '.github/workflows/ci.yml': 'new\n' });
    run(repo.dir, ['commit', '-qam', 'main']);
    const main = run(repo.dir, ['rev-parse', 'HEAD']);
    const out = mkdtempSync(join(tmpdir(), 'eval-out-'));
    writeFileSync(join(out, 'patch.diff'), '');
    writeFileSync(join(out, 'overlay.diff'), '');
    const result = {
      run_id: 'r2',
      task: '1',
      config: 'bare',
      repeat: 1,
      base_sha: base,
      verdict: 'failed',
      layer_conflicts: [],
    };
    writeFileSync(join(out, 'result.json'), JSON.stringify(result));
    const stored = storeTrial(repo.dir, out, main);
    assert.ok(stored !== null);
    assert.equal(
      run(repo.dir, ['show', `${stored.commit}:.github/workflows/ci.yml`]),
      'new',
    );
    assert.equal(run(repo.dir, ['show', `${stored.commit}:a.ts`]), 'base');
  });
});
