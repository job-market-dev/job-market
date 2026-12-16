import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type {
  HumanLabel,
  JudgeAnswer,
  QuestionId,
  Verdict,
} from '../../types.ts';
import {
  aggregateCell,
  agreement,
  configTotal,
  type CellTrial,
} from '../aggregate.ts';

function answer(question: QuestionId, value: string): JudgeAnswer {
  return {
    question,
    answer: value,
    reason: 'причина',
    unsure: false,
    votes: [],
    rubric_version: 'r1',
  };
}

function trial(
  verdict: Verdict,
  options: { j5?: string; flags?: readonly string[]; cost?: number } = {},
): CellTrial {
  return {
    verdict,
    judge:
      verdict === 'error'
        ? null
        : [answer('J1', 'да'), answer('J5', options.j5 ?? '4')],
    cost_usd: options.cost ?? 1,
    duration_s: 600,
    flags: options.flags ?? [],
    hidden_tests: { ok: true, passed: 3, failed: 0, total: 3 },
    p2p: { ok: true, passed: 10, failed: 0, total: 10 },
    checks: {
      types: 'ok',
      lint: 'ok',
      effect_patterns_new: 0,
      effect_patterns_new_findings: [],
    },
  };
}

function label(
  trialId: string,
  question: QuestionId,
  value: string,
): HumanLabel {
  return {
    trial: trialId,
    question,
    answer: value,
    labeled_at: '2026-12-21T10:00:00.000Z',
  };
}

describe('aggregateCell', () => {
  it('не считает сбой в долю: 2 passed и 1 error — 2 из 2, все да', () => {
    const cell = aggregateCell([
      trial('passed'),
      trial('passed'),
      trial('error'),
    ]);
    if (cell.status !== 'ok') return assert.fail('нет данных');
    assert.equal(cell.passed, 2);
    assert.equal(cell.graded, 2);
    assert.equal(cell.errors, 1);
    assert.equal(cell.passRate, 1);
    assert.equal(cell.allPassed, true);
  });

  it('2 passed и 1 failed — 2 из 3, все нет', () => {
    const cell = aggregateCell([
      trial('passed'),
      trial('passed'),
      trial('failed'),
    ]);
    if (cell.status !== 'ok') return assert.fail('нет данных');
    assert.equal(cell.passed, 2);
    assert.equal(cell.graded, 3);
    assert.equal(cell.allPassed, false);
  });

  it('считает пометки ⚠, но они не меняют долю', () => {
    const plain = aggregateCell([trial('passed'), trial('failed')]);
    const flagged = aggregateCell([
      trial('passed', { flags: ['искал ответ', 'судья не уверен'] }),
      trial('failed', { flags: ['судья не уверен'] }),
    ]);
    if (plain.status !== 'ok' || flagged.status !== 'ok')
      return assert.fail('нет данных');
    assert.equal(flagged.flags, 3);
    assert.equal(plain.flags, 0);
    assert.equal(flagged.passRate, plain.passRate);
  });

  it('средний J5 с min и max и средняя стоимость', () => {
    const cell = aggregateCell([
      trial('passed', { j5: '5', cost: 1 }),
      trial('failed', { j5: '2', cost: 0.5 }),
      trial('failed', { j5: '3', cost: 1.5 }),
    ]);
    if (cell.status !== 'ok') return assert.fail('нет данных');
    assert.deepEqual(cell.j5, { mean: 10 / 3, min: 2, max: 5 });
    assert.equal(cell.costUsd, 1);
  });

  it('задача без ref — нет данных', () => {
    assert.deepEqual(aggregateCell([]), { status: 'no-data' });
  });

  it('все повторы сбоем — доли нет', () => {
    const cell = aggregateCell([trial('error')]);
    if (cell.status !== 'ok') return assert.fail('нет данных');
    assert.equal(cell.passRate, null);
    assert.equal(cell.allPassed, false);
  });
});

describe('configTotal', () => {
  it('среднее долей по задачам ± стандартная ошибка, без задач без данных', () => {
    const total = configTotal([
      aggregateCell([trial('passed'), trial('passed')]),
      aggregateCell([trial('failed'), trial('failed')]),
      aggregateCell([]),
    ]);
    assert.equal(total.tasks, 2);
    assert.equal(total.mean, 0.5);
    assert.equal(total.stderr, 0.5);
  });

  it('одна задача — без разброса', () => {
    const total = configTotal([
      aggregateCell([trial('passed'), trial('failed')]),
    ]);
    assert.deepEqual(total, { tasks: 1, mean: 0.5, stderr: null });
  });
});

describe('agreement', () => {
  const trials = [
    { id: 'r/112/current/1', judge: [answer('J1', 'да'), answer('J5', '2')] },
    { id: 'r/112/bare/1', judge: [answer('J1', 'да'), answer('J5', '5')] },
  ];

  it('J1 Ivan «да», судья «да» — совпало', () => {
    const result = agreement(trials, [label('r/112/current/1', 'J1', 'да')]);
    assert.deepEqual(
      result.questions.find((item) => item.question === 'J1'),
      {
        question: 'J1',
        matched: 1,
        total: 1,
      },
    );
    assert.deepEqual(result.mismatches, []);
  });

  it('J5 Ivan 4, судья 2 — не совпало, расхождение с id прогона', () => {
    const result = agreement(trials, [label('r/112/current/1', 'J5', '4')]);
    assert.deepEqual(result.mismatches, [
      { trial: 'r/112/current/1', question: 'J5', human: '4', judge: '2' },
    ]);
  });

  it('J5 4 и 5 — совпало', () => {
    const result = agreement(trials, [label('r/112/bare/1', 'J5', '4')]);
    assert.equal(
      result.questions.find((item) => item.question === 'J5')?.matched,
      1,
    );
  });

  it('берёт последнюю оценку и пропускает чужие прогоны', () => {
    const result = agreement(trials, [
      label('r/112/current/1', 'J1', 'нет'),
      {
        ...label('r/112/current/1', 'J1', 'да'),
        labeled_at: '2026-12-22T10:00:00.000Z',
      },
      label('other/1/current/1', 'J1', 'нет'),
    ]);
    assert.equal(result.trials, 1);
    assert.equal(
      result.questions.find((item) => item.question === 'J1')?.matched,
      1,
    );
    assert.deepEqual(result.mismatches, []);
  });
});
