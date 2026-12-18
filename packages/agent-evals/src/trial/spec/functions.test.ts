import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { resultFixture } from '../../spec/fixtures.test-utils.ts';
import {
  conditionsOf,
  configStats,
  failureCounts,
  passCounts,
} from '../functions.ts';
import type { TrialResult } from '../schemas.ts';
import type { TrialSummary } from '../types.ts';

function trial(
  config: string,
  repeat: number,
  result: TrialResult | null,
  status: TrialSummary['status'] = 'done',
): TrialSummary {
  return {
    id: repeat,
    runId: 1,
    task: '138',
    config,
    repeat,
    status,
    verdict: status === 'done' ? (result?.verdict ?? 'error') : null,
    result,
    jobUrl: null,
    startedAt: null,
    finishedAt: null,
  };
}

describe('trial functions', () => {
  test('a passed trial meets every condition', () => {
    assert.ok(
      conditionsOf(resultFixture()).every((condition) => condition.ok === true),
    );
  });

  test('failed tests and a low quality score are the failed conditions', () => {
    const result = resultFixture({
      verdict: 'failed',
      hidden_tests: { ok: false, passed: 1, failed: 2, total: 3 },
      judge: [
        ...(resultFixture().judge ?? []).filter(
          (answer) => answer.question !== 'J5',
        ),
        {
          question: 'J5',
          answer: '2',
          reason: 'хуже',
          unsure: false,
          votes: [],
        },
      ],
    });
    const failed = conditionsOf(result).filter(
      (condition) => condition.ok === false,
    );
    assert.deepEqual(
      failed.map((condition) => condition.detail),
      ['прошло 1 из 3', '2 из 5'],
    );
  });

  test('stats leave errors out of the pass rate', () => {
    const trials = [
      trial('current', 1, resultFixture()),
      trial('current', 2, resultFixture({ verdict: 'failed', cost_usd: 4 })),
      trial('current', 3, null),
      trial('current', 4, null, 'running'),
      trial('bare', 1, resultFixture({ config: 'bare' })),
    ];
    const stats = configStats('current', trials);
    assert.equal(stats.total, 4);
    assert.equal(stats.done, 3);
    assert.equal(stats.errors, 1);
    assert.equal(stats.passRate, 0.5);
    assert.equal(stats.costUsd, 3);
    assert.equal(stats.quality, 4);
  });

  test('failure reasons are counted over failed trials', () => {
    const failed = resultFixture({
      verdict: 'failed',
      checks: {
        types: 'ok',
        lint: 'fail',
        effect_patterns_new: 0,
        effect_patterns_new_findings: [],
      },
    });
    const counts = failureCounts([
      trial('current', 1, failed),
      trial('current', 2, failed),
      trial('current', 3, resultFixture()),
    ]);
    assert.deepEqual([...counts], [['Линтер (lint)', 2]]);
  });

  test('pass counts sum rows of one run and config', () => {
    const counts = passCounts(
      [
        {
          runId: 1,
          config: 'current',
          status: 'done',
          verdict: 'passed',
          count: 2,
        },
        {
          runId: 1,
          config: 'current',
          status: 'done',
          verdict: 'failed',
          count: 1,
        },
        {
          runId: 1,
          config: 'current',
          status: 'done',
          verdict: 'error',
          count: 1,
        },
        {
          runId: 1,
          config: 'current',
          status: 'queued',
          verdict: null,
          count: 3,
        },
        {
          runId: 2,
          config: 'current',
          status: 'done',
          verdict: 'passed',
          count: 5,
        },
      ],
      1,
      'current',
    );
    assert.deepEqual(counts, { passed: 2, graded: 3, pending: 3 });
  });
});
