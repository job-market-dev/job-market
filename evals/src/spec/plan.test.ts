import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { parseRunFile, planMatrix } from '../plan.ts';
import type { PlanInput } from '../plan.ts';
import { configFixture } from './config.test-utils.ts';

const input = (overrides: Partial<PlanInput>): PlanInput => ({
  tasks: ['112', '109'],
  configs: ['current', 'bare'],
  repeats: 1,
  knownConfigs: ['current', 'bare', 'no-agents-md'],
  isValidated: () => true,
  ...overrides,
});

describe('planMatrix', () => {
  test('2 tasks × 2 configs × 1 repeat = 4 combinations', () => {
    assert.equal(planMatrix(input({})).length, 4);
  });

  test('0 repeats is an error', () => {
    assert.throws(() => planMatrix(input({ repeats: 0 })), /повторов/u);
  });

  test('a task without p2p is refused', () => {
    assert.throws(
      () =>
        planMatrix(
          input({ tasks: ['116'], isValidated: (task) => task !== '116' }),
        ),
      /задача 116 не проверена/u,
    );
  });

  test('more than 256 combinations is refused with the count and the limit', () => {
    const tasks = Array.from({ length: 10 }, (_, index) => String(index));
    const configs = Array.from({ length: 9 }, (_, index) => `c${index}`);
    assert.throws(
      () =>
        planMatrix(
          input({ tasks, configs, knownConfigs: configs, repeats: 3 }),
        ),
      /270.*256/u,
    );
  });

  test('an unknown config is refused', () => {
    assert.throws(
      () => planMatrix(input({ configs: ['dev'] })),
      /конфига dev нет/u,
    );
  });
});

describe('parseRunFile', () => {
  test('the run from the database gives tasks, repeats and config snapshots', () => {
    const run = parseRunFile({
      id: 7,
      tasks: ['138'],
      repeats: 2,
      configs: [configFixture('current'), configFixture('bare')],
    });
    assert.equal(run.id, 7);
    assert.deepEqual(
      run.configs.map((config) => config.settings.agents_md_root),
      ['main', 'none'],
    );
  });

  test('a file without configs is refused', () => {
    assert.throws(
      () => parseRunFile({ id: 7, tasks: ['138'], repeats: 1 }),
      /id, tasks, repeats, configs/u,
    );
  });
});
