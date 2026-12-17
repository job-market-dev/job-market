import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { settingsFixture } from '../../spec/fixtures.test-utils.ts';
import {
  fileGroupOf,
  fileOverride,
  filePathProblem,
  settingsText,
  skillNameProblem,
  skillOf,
  toolGroupsOf,
  toolsOf,
  withFileOverride,
  withoutFileOverride,
} from '../functions.ts';

describe('config functions', () => {
  test('files are grouped into AGENTS.md, skills and the rest', () => {
    assert.equal(fileGroupOf('AGENTS.md'), 'agents');
    assert.equal(fileGroupOf('packages/boards/AGENTS.md'), 'agents');
    assert.equal(fileGroupOf('.claude/skills/open-pr/SKILL.md'), 'skills');
    assert.equal(skillOf('.claude/skills/open-pr/SKILL.md'), 'open-pr');
    assert.equal(fileGroupOf('.claude/settings.json'), 'other');
  });

  test('a skill name is one folder name', () => {
    assert.equal(skillNameProblem('open-pr'), undefined);
    for (const skill of ['', '.', '..', '../../..', 'a/b'])
      assert.notEqual(skillNameProblem(skill), undefined, skill);
  });

  test('paths must stay inside the repository', () => {
    assert.equal(filePathProblem('apps/web/AGENTS.md'), undefined);
    for (const path of [
      '',
      '/etc/passwd',
      'a/../b',
      '.git/config',
      'a\\b',
      'apps/web/CLAUDE.md',
    ])
      assert.notEqual(filePathProblem(path), undefined, path);
  });

  test('settings text lists every setting and own files sorted', () => {
    const text = settingsText({
      ...settingsFixture,
      files: [
        { path: 'b/AGENTS.md', content: null },
        { path: 'a/AGENTS.md', content: 'свой' },
      ],
    });
    assert.ok(text.includes('Корневой AGENTS.md: из main'));
    assert.ok(
      text.indexOf('## Файл a/AGENTS.md') <
        text.indexOf('## Файл b/AGENTS.md: удалить'),
    );
  });

  test('tools split into standard, Bash commands and the rest and back', () => {
    const tools = ['Read', 'Bash(git:*)', 'mcp__x__y', 'Bash(pnpm:*)'];
    const groups = toolGroupsOf(tools);
    assert.deepEqual(groups, {
      standard: ['Read'],
      bash: ['git', 'pnpm'],
      other: ['mcp__x__y'],
    });
    assert.deepEqual(toolsOf(groups).toSorted(), tools.toSorted());
  });

  test('file override is set, replaced and cleared by path', () => {
    const removed = withFileOverride([], 'AGENTS.md', null);
    assert.equal(fileOverride(removed, 'AGENTS.md'), null);
    const replaced = withFileOverride(removed, 'AGENTS.md', 'text');
    assert.equal(fileOverride(replaced, 'AGENTS.md'), 'text');
    assert.equal(replaced.length, 1);
    assert.deepEqual(withoutFileOverride(replaced, 'AGENTS.md'), []);
    assert.equal(fileOverride([], 'AGENTS.md'), undefined);
  });
});
