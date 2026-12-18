import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { AgentEvals } from '@job-market/agent-evals/client';

import { configRows, summarySentence, visibleTasks } from '../run-view.ts';

function trial(
  task: string,
  config: string,
  verdict: AgentEvals.TrialSummary['verdict'],
): AgentEvals.TrialSummary {
  return {
    id: 0,
    runId: 1,
    task,
    config,
    repeat: 1,
    status: verdict === null ? 'running' : 'done',
    verdict,
    result: null,
    jobUrl: null,
    startedAt: null,
    finishedAt: null,
  };
}

const trials = [
  trial('1', 'a', 'passed'),
  trial('1', 'a', 'passed'),
  trial('1', 'b', 'passed'),
  trial('1', 'b', 'failed'),
  trial('2', 'a', 'passed'),
  trial('2', 'b', 'passed'),
  trial('2', 'b', 'error'),
];

function snapshot(name: string): AgentEvals.ConfigSnapshot {
  return {
    name,
    description: '',
    settings: {
      model: 'opus',
      effort: null,
      prompt: '{{issue}} {{instruction}}',
      append_system_prompt: null,
      agents_md_root: 'main',
      agents_md_packages: 'base',
      skills: 'main',
      skills_disabled: [],
      files: [],
      allowed_tools: ['Read'],
      disallowed_tools: [],
    },
  };
}

describe('run view', () => {
  test('task filters show where configs differ and where a trial failed', () => {
    const tasks = ['1', '2'];
    assert.deepEqual(visibleTasks(tasks, ['a', 'b'], trials, 'all'), tasks);
    assert.deepEqual(visibleTasks(tasks, ['a', 'b'], trials, 'different'), [
      '1',
    ]);
    assert.deepEqual(visibleTasks(tasks, ['a', 'b'], trials, 'failed'), ['1']);
  });

  test('rows carry the delta against the baseline, errors are not graded', () => {
    const rows = configRows([snapshot('a'), snapshot('b')], trials, 'a');
    assert.deepEqual(
      rows.map((row) => [row.config, row.passRate, row.errors, row.delta]),
      [
        ['a', 1, 0, null],
        ['b', 2 / 3, 1, 2 / 3 - 1],
      ],
    );
    assert.deepEqual(
      rows.map((row) => row.comparison),
      ['same', 'same'],
    );
  });

  test('summary names the best config or says there are no results', () => {
    const rows = configRows([snapshot('a'), snapshot('b')], trials, 'a');
    assert.match(summarySentence(rows, 'a'), /^Чаще всех зачтён a: 3 из 3\./u);
    const empty = configRows([snapshot('a')], [trial('1', 'a', null)], 'a');
    assert.equal(
      summarySentence(empty, 'a'),
      'Итогов пока нет: ни одна попытка не дошла до оценки.',
    );
  });
});
