import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  bypassesFilter,
  configNames,
  loadConfig,
  parseConfig,
} from '../config.ts';

const tools = 'allowed_tools: [Read, Edit, "Bash(pnpm:*)"]';

describe('config', () => {
  test('current takes root AGENTS.md and skills from main, package AGENTS.md from base', () => {
    const config = loadConfig('current');
    assert.equal(config.agents_md_root, 'main');
    assert.equal(config.agents_md_packages, 'base');
    assert.equal(config.skills, 'main');
    assert.equal(config.effort, null);
  });

  test('bare has no AGENTS.md and no skills', () => {
    const config = loadConfig('bare');
    assert.equal(config.agents_md_root, 'none');
    assert.equal(config.agents_md_packages, 'none');
    assert.equal(config.skills, 'none');
  });

  test('the three configs of the plan exist', () => {
    assert.deepEqual(configNames(), ['bare', 'current', 'no-agents-md']);
  });

  test('WebSearch in allowed_tools is reported as bypassing the filter', () => {
    const config = parseConfig(
      'search',
      `description: x\nmodel: opus\nagents_md_root: main\nagents_md_packages: base\nskills: main\nallowed_tools: [Read, WebSearch]`,
    );
    assert.deepEqual(bypassesFilter(config), ['WebSearch']);
  });

  test('an unknown source names the field and the allowed values', () => {
    assert.throws(
      () =>
        parseConfig(
          'broken',
          `description: x\nmodel: opus\nagents_md_root: dev\nagents_md_packages: base\nskills: main\n${tools}`,
        ),
      /agents_md_root.*main, base, none.*dev/u,
    );
  });
});
