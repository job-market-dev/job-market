import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  bypassesFilter,
  layerPathProblem,
  parseConfig,
  skillNameProblem,
} from '../config.ts';
import { configFixture } from './config.test-utils.ts';

const snapshot = (settings: Record<string, unknown>) => ({
  name: 'x',
  description: 'x',
  settings: { ...configFixture('current').settings, ...settings },
});

describe('config', () => {
  test('a snapshot from the database parses as is', () => {
    const config = parseConfig(snapshot({}));
    assert.deepEqual(config.settings, configFixture('current').settings);
    assert.equal(config.name, 'x');
  });

  test('WebSearch in allowed_tools is reported as bypassing the filter', () => {
    const config = parseConfig(
      snapshot({ allowed_tools: ['Read', 'WebSearch'] }),
    );
    assert.deepEqual(bypassesFilter(config), ['WebSearch']);
  });

  test('an unknown source names the field and the allowed values', () => {
    assert.throws(
      () => parseConfig(snapshot({ agents_md_root: 'dev' })),
      /agents_md_root.*main, base, none.*dev/u,
    );
  });

  test('a prompt without {{instruction}} is refused', () => {
    assert.throws(
      () => parseConfig(snapshot({ prompt: 'Задача {{issue}}' })),
      /prompt.*\{\{instruction\}\}/u,
    );
  });

  test('a file outside the repository is refused', () => {
    assert.throws(
      () =>
        parseConfig(
          snapshot({ files: [{ path: '../x/AGENTS.md', content: '' }] }),
        ),
      /files/u,
    );
    assert.equal(layerPathProblem('apps/web/AGENTS.md'), undefined);
    assert.notEqual(layerPathProblem('.git/config'), undefined);
    assert.notEqual(layerPathProblem('CLAUDE.md'), undefined);
    assert.equal(skillNameProblem('open-pr'), undefined);
    for (const skill of ['', '.', '..', '../../..', 'a/b', 'a\\b'])
      assert.notEqual(skillNameProblem(skill), undefined, skill);
    assert.notEqual(layerPathProblem('/etc/passwd'), undefined);
  });
});
