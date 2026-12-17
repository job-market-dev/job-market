import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { prepareWorkdir } from '../prepare.ts';
import { configFixture } from './config.test-utils.ts';
import { repoWithCommit, run, writeFiles } from './git-fixture.test-utils.ts';

describe('prepareWorkdir', () => {
  test('task 35 with current: no CLAUDE.md, root AGENTS.md from main, package AGENTS.md from base, one commit, no remote', () => {
    const repo = repoWithCommit({
      'CLAUDE.md': '@AGENTS.md\n',
      'AGENTS.md': 'base root\n',
      'packages/logger/AGENTS.md': 'base logger\n',
      'packages/logger/src/index.ts': 'export {};\n',
    });
    writeFiles(repo.dir, {
      'AGENTS.md': 'main root\n',
      'packages/logger/AGENTS.md': 'main logger\n',
      '.claude/skills/open-pr/SKILL.md': 'skill\n',
    });
    run(repo.dir, ['rm', '-q', 'CLAUDE.md']);
    run(repo.dir, ['add', '-A']);
    run(repo.dir, ['commit', '-q', '-m', 'main']);
    const workdir = join(mkdtempSync(join(tmpdir(), 'eval-work-')), 'work');
    const prepared = prepareWorkdir({
      workdir,
      baseSha: repo.sha,
      config: configFixture('current'),
      repo: repo.dir,
      mainRef: 'HEAD',
    });
    assert.ok(!existsSync(join(workdir, 'CLAUDE.md')));
    assert.equal(
      readFileSync(join(workdir, 'AGENTS.md'), 'utf8'),
      'main root\n',
    );
    assert.equal(
      readFileSync(join(workdir, 'packages/logger/AGENTS.md'), 'utf8'),
      'base logger\n',
    );
    assert.ok(existsSync(join(workdir, '.claude/skills/open-pr/SKILL.md')));
    assert.equal(run(workdir, ['rev-list', '--count', 'HEAD']), '1');
    assert.equal(run(workdir, ['remote']), '');
    assert.deepEqual([...prepared.layerPaths].toSorted(), [
      '.claude/skills/open-pr/SKILL.md',
      'AGENTS.md',
      'CLAUDE.md',
    ]);
  });

  test('bare removes every AGENTS.md and skills', () => {
    const repo = repoWithCommit({
      'AGENTS.md': 'root\n',
      'apps/web/AGENTS.md': 'web\n',
      '.claude/skills/x/SKILL.md': 's\n',
      'a.ts': '1\n',
    });
    const workdir = join(mkdtempSync(join(tmpdir(), 'eval-work-')), 'work');
    prepareWorkdir({
      workdir,
      baseSha: repo.sha,
      config: configFixture('bare'),
      repo: repo.dir,
      mainRef: 'HEAD',
    });
    assert.ok(!existsSync(join(workdir, 'AGENTS.md')));
    assert.ok(!existsSync(join(workdir, 'apps/web/AGENTS.md')));
    assert.ok(!existsSync(join(workdir, '.claude/skills')));
    assert.ok(existsSync(join(workdir, 'a.ts')));
  });

  test('disabled skills go away and own files replace or delete files', () => {
    const repo = repoWithCommit({
      'AGENTS.md': 'root\n',
      'apps/web/AGENTS.md': 'web\n',
      '.claude/skills/keep/SKILL.md': 'keep\n',
      '.claude/skills/drop/SKILL.md': 'drop\n',
    });
    const workdir = join(mkdtempSync(join(tmpdir(), 'eval-work-')), 'work');
    const prepared = prepareWorkdir({
      workdir,
      baseSha: repo.sha,
      config: configFixture('current', {
        agents_md_root: 'base',
        skills: 'base',
        skills_disabled: ['drop'],
        files: [
          { path: 'apps/web/AGENTS.md', content: null },
          { path: 'AGENTS.md', content: 'свои правила\n' },
          { path: '.claude/skills/new/SKILL.md', content: 'new\n' },
        ],
      }),
      repo: repo.dir,
      mainRef: 'HEAD',
    });
    assert.equal(
      readFileSync(join(workdir, 'AGENTS.md'), 'utf8'),
      'свои правила\n',
    );
    assert.ok(!existsSync(join(workdir, 'apps/web/AGENTS.md')));
    assert.ok(!existsSync(join(workdir, '.claude/skills/drop')));
    assert.ok(existsSync(join(workdir, '.claude/skills/keep/SKILL.md')));
    assert.ok(existsSync(join(workdir, '.claude/skills/new/SKILL.md')));
    assert.deepEqual([...prepared.layerPaths].toSorted(), [
      '.claude/skills/drop/SKILL.md',
      '.claude/skills/new/SKILL.md',
      'AGENTS.md',
      'apps/web/AGENTS.md',
    ]);
  });
});
