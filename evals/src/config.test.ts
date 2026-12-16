import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  bypassesFilter,
  configNames,
  loadConfig,
  parseConfig,
  writeConfigs,
} from './config.ts';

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

  test('a prompt without {{instruction}} is refused', () => {
    assert.throws(
      () =>
        parseConfig(
          'x',
          `description: d\nmodel: opus\nagents_md_root: main\nagents_md_packages: base\nskills: main\n${tools}\nprompt: "issue {{issue}}"`,
        ),
      /prompt/u,
    );
  });

  test('configs from the request become files that load with their prompt', () => {
    const dir = mkdtempSync(join(tmpdir(), 'eval-configs-'));
    const names = writeConfigs(
      JSON.stringify([
        {
          name: 'short-prompt',
          description: 'd',
          model: 'sonnet',
          effort: 'high',
          agents_md_root: 'none',
          agents_md_packages: 'none',
          skills: 'main',
          allowed_tools: ['Read'],
          prompt: '#{{issue}}\n{{instruction}}',
        },
      ]),
      dir,
    );
    assert.deepEqual(names, ['short-prompt']);
    assert.deepEqual(readdirSync(dir), ['short-prompt.yaml']);
  });

  test('a config from the request with a bad name is refused', () => {
    const dir = mkdtempSync(join(tmpdir(), 'eval-configs-'));
    assert.throws(
      () => writeConfigs(JSON.stringify([{ name: '../x' }]), dir),
      /недопустимое имя/u,
    );
  });
});
