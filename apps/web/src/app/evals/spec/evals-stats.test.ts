import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { EvalResult, EvalRun, EvalTrial } from '../evals-model.ts';
import {
  type Check,
  checksOf,
  failureReasons,
  isUnsure,
  type Stats,
  statsOf,
  verdictFor,
} from '../evals-stats.ts';

const tests = { ok: true, passed: 3, failed: 0, total: 3 };

function judgeAnswer(question: string, answer: string, unsure = false) {
  return { question, answer, reason: '', unsure, votes: [] };
}

const passedResult: EvalResult = {
  run_id: '1',
  task: 'task-a',
  config: 'baseline',
  repeat: 1,
  issue: 1,
  title: 'Задача',
  base_sha: 'base',
  reference_sha: 'reference',
  config_snapshot: {
    name: 'baseline',
    description: '',
    model: 'opus',
    effort: null,
    agents_md_root: 'main',
    agents_md_packages: 'main',
    skills: 'main',
    allowed_tools: ['Read'],
  },
  model: 'opus',
  cli_version: null,
  agent_status: 'success',
  agent_reason: null,
  num_turns: 10,
  cost_usd: 2,
  duration_s: 600,
  hidden_tests: tests,
  p2p: tests,
  checks: { types: 'ok', lint: 'ok', effect_patterns_new: 0 },
  answer_search_hits: [],
  judge: [
    judgeAnswer('J1', 'да'),
    judgeAnswer('J2', 'да'),
    judgeAnswer('J3', 'да'),
    judgeAnswer('J4', 'да'),
    judgeAnswer('J5', '4'),
    judgeAnswer('L', 'нет'),
  ],
  verdict: 'passed',
  flags: [],
};

const failedResult: EvalResult = {
  ...passedResult,
  hidden_tests: { ok: false, passed: 1, failed: 2, total: 3 },
  judge: [
    judgeAnswer('J1', 'да', true),
    judgeAnswer('J2', 'да'),
    judgeAnswer('J3', 'да'),
    judgeAnswer('J4', 'да'),
    judgeAnswer('J5', '2'),
    judgeAnswer('L', 'нет'),
  ],
  cost_usd: 4,
  duration_s: 1200,
  verdict: 'failed',
};

const errorResult: EvalResult = {
  ...passedResult,
  hidden_tests: null,
  p2p: null,
  checks: null,
  judge: null,
  cost_usd: null,
  duration_s: 60,
  verdict: 'error',
};

function trialOf(
  task: string,
  config: string,
  repeat: number,
  result: EvalResult | null,
): EvalTrial {
  return {
    task,
    config,
    repeat,
    phase: result === null ? 'agent' : 'done',
    result,
    sha: null,
    jobUrl: null,
  };
}

function runOf(trials: readonly EvalTrial[]): EvalRun {
  return {
    id: 1,
    number: 1,
    evalId: 'eval',
    status: 'running',
    branch: 'main',
    startedAt: '2026-12-01T00:00:00Z',
    title: 'run',
    url: '',
    trials,
  };
}

function statsWith(n: number, passed: number, costPerTrial: number): Stats {
  return {
    n,
    passed,
    allRepeatsTasks: null,
    tasks: 1,
    byCheck: {},
    j5: null,
    unsure: 0,
    errors: 0,
    costPerTrial,
    costTotal: costPerTrial * n,
    minutes: 0,
  };
}

function failingChecksOf(result: EvalResult): readonly string[] {
  return checksOf(result)
    .filter((check) => !check.ok)
    .map((check) => check.id);
}

function checkOf(result: EvalResult, id: string): Check {
  const check = checksOf(result).find((item) => item.id === id);
  assert.ok(check !== undefined, `no check ${id}`);
  return check;
}

describe('checksOf', () => {
  test('a passed result passes all ten checks', () => {
    assert.equal(checksOf(passedResult).length, 10);
    assert.deepEqual(failingChecksOf(passedResult), []);
  });

  test('failed tests and a low J5 fail their checks', () => {
    assert.deepEqual(failingChecksOf(failedResult), ['hidden', 'J5']);
  });

  test('an unsure judge answer is marked in the check value', () => {
    assert.equal(
      checkOf(failedResult, 'J1').value,
      'судья не уверен → считаем «нет»',
    );
  });

  test('an answer found in the log fails the search check', () => {
    const search = checkOf(
      { ...passedResult, answer_search_hits: ['git log'] },
      'L',
    );
    assert.equal(search.ok, false);
    assert.equal(search.value, 'нашли в логе: git log');
  });

  test('a result without checks fails the types and Effect checks', () => {
    const failing = new Set(failingChecksOf(errorResult));
    assert.ok(failing.has('checks'));
    assert.ok(failing.has('effect'));
  });
});

describe('isUnsure', () => {
  test('any unsure answer makes the result unsure', () => {
    assert.equal(isUnsure(failedResult), true);
    assert.equal(isUnsure(passedResult), false);
    assert.equal(isUnsure(errorResult), false);
  });
});

describe('statsOf', () => {
  const run = runOf([
    trialOf('task-a', 'baseline', 1, passedResult),
    trialOf('task-a', 'baseline', 2, passedResult),
    trialOf('task-b', 'baseline', 1, passedResult),
    trialOf('task-b', 'baseline', 2, failedResult),
    trialOf('task-c', 'baseline', 1, errorResult),
    trialOf('task-c', 'baseline', 2, null),
    trialOf('task-a', 'other', 1, failedResult),
  ]);

  test('errors and unfinished trials are not graded but errors cost money', () => {
    const stats = statsOf(run, 'baseline');
    assert.equal(stats.n, 4);
    assert.equal(stats.passed, 3);
    assert.equal(stats.errors, 1);
    assert.equal(stats.unsure, 1);
    assert.equal(stats.tasks, 3);
    assert.equal(stats.costTotal, 10);
    assert.equal(stats.costPerTrial, 2);
    assert.equal(stats.j5, 3.5);
    assert.equal(stats.minutes, (600 * 3 + 1200 + 60) / 5 / 60);
  });

  test('a task counts as passed in all repeats only when every repeat passed', () => {
    assert.equal(statsOf(run, 'baseline').allRepeatsTasks, 1);
  });

  test('checks are counted per graded result', () => {
    const byCheck = statsOf(run, 'baseline').byCheck;
    assert.equal(byCheck['hidden'], 3);
    assert.equal(byCheck['p2p'], 4);
  });

  test('with one repeat there is no all-repeats count', () => {
    const single = runOf([trialOf('task-a', 'baseline', 1, passedResult)]);
    assert.equal(statsOf(single, 'baseline').allRepeatsTasks, null);
  });
});

describe('verdictFor', () => {
  test('one passed trial of difference is the same quality', () => {
    const { grade } = verdictFor(
      statsWith(10, 5, 2),
      statsWith(10, 6, 2),
      'baseline',
      'other',
    );
    assert.equal(grade.label, 'Примерно одинаково');
  });

  test('two passed trials more is better, two less is worse', () => {
    assert.equal(
      verdictFor(statsWith(10, 5, 2), statsWith(10, 7, 2), 'b', 'o').grade
        .label,
      'Лучше',
    );
    assert.equal(
      verdictFor(statsWith(10, 5, 2), statsWith(10, 3, 2), 'b', 'o').grade
        .label,
      'Хуже',
    );
  });

  test('a price difference within the tolerance is the same price', () => {
    const { grade, text } = verdictFor(
      statsWith(10, 5, 2),
      statsWith(10, 5, 2.1),
      'b',
      'o',
    );
    assert.equal(grade.label, 'Примерно одинаково');
    assert.match(text, /По цене одинаково\.$/u);
  });

  test('a cheaper config with the same quality is reported as cheaper', () => {
    assert.equal(
      verdictFor(statsWith(10, 5, 2), statsWith(10, 5, 1), 'b', 'o').grade
        .label,
      'Так же, но дешевле',
    );
  });

  test('better but dearer and worse but cheaper are told apart', () => {
    assert.equal(
      verdictFor(statsWith(10, 5, 2), statsWith(10, 8, 3), 'b', 'o').grade
        .label,
      'Лучше, но дороже',
    );
    assert.equal(
      verdictFor(statsWith(10, 5, 2), statsWith(10, 2, 1), 'b', 'o').grade
        .label,
      'Хуже, но дешевле',
    );
  });

  test('the text names both configs and the counts', () => {
    const { text } = verdictFor(
      statsWith(10, 5, 2),
      statsWith(10, 8, 1),
      'baseline',
      'other',
    );
    assert.equal(
      text,
      'other лучше, чем baseline: зачтено 8 из 10 попыток против 5 из 10. Дешевле: $1.0 против $2.0 за попытку.',
    );
  });
});

describe('failureReasons', () => {
  test('reasons of failed trials are counted, most frequent first', () => {
    const brokeOldTests: EvalResult = {
      ...failedResult,
      p2p: { ok: false, passed: 0, failed: 1, total: 1 },
    };
    assert.deepEqual(
      failureReasons([
        trialOf('a', 'baseline', 1, failedResult),
        trialOf('b', 'baseline', 1, brokeOldTests),
        trialOf('c', 'baseline', 1, passedResult),
        trialOf('d', 'baseline', 1, errorResult),
        trialOf('e', 'baseline', 1, null),
      ]),
      [
        ['упали тесты задачи', 2],
        ['качество ниже эталона (J5)', 2],
        ['сломал старые тесты', 1],
      ],
    );
  });
});
