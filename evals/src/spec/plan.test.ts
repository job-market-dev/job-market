import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { planMatrix, runId, splitList } from '../plan.ts';
import type { PlanInput } from '../plan.ts';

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

describe('helpers', () => {
  test('all expands to every item', () => {
    assert.deepEqual(splitList('all', ['a', 'b']), ['a', 'b']);
    assert.deepEqual(splitList('112, 109', ['a']), ['112', '109']);
  });

  test('run id is the date and the run number', () => {
    assert.equal(runId(new Date('2026-12-20T10:00:00Z'), '7'), '2026-12-20-7');
  });
});
