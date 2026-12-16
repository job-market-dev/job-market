import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { Grade } from '../grade.ts';
import type { AgentSummary } from '../run-agent.ts';
import type { JudgeAnswer, QuestionId } from '../types.ts';
import { flagsOf, verdictOf } from '../verdict.ts';

const agent: AgentSummary = {
  agent_status: 'done',
  agent_reason: null,
  model: null,
  cli_version: null,
  num_turns: 1,
  cost_usd: 1,
  duration_s: 1,
};

const green = { ok: true, passed: 3, failed: 0, total: 3 };

const grade: Grade = {
  changed_files: ['a.ts'],
  hidden_tests: green,
  p2p: green,
  checks: {
    types: 'ok',
    lint: 'ok',
    effect_patterns_new: 0,
    effect_patterns_new_findings: [],
  },
  layer_conflicts: [],
};

const answers = (
  overrides: Partial<Record<QuestionId, [string, boolean]>> = {},
): JudgeAnswer[] =>
  (['J1', 'J2', 'J3', 'J4', 'J5', 'L'] as const).map((question) => {
    const [answer, unsure] = overrides[question] ?? [
      question === 'J5' ? '4' : question === 'L' ? 'нет' : 'да',
      false,
    ];
    return {
      question,
      answer,
      reason: '',
      unsure,
      votes: [],
      rubric_version: 'x',
    };
  });

const run = (
  judge: JudgeAnswer[],
  extra: { agent?: AgentSummary; hits?: string[] } = {},
) => ({
  agent: extra.agent ?? agent,
  grade,
  judge,
  answerSearchHits: extra.hits ?? [],
});

describe('verdict', () => {
  test('all yes and J5 = 4 → passed; J5 = 3 → failed', () => {
    assert.equal(verdictOf(run(answers())), 'passed');
    assert.equal(verdictOf(run(answers({ J5: ['3', false] }))), 'failed');
  });

  test('J2 unsure by majority → failed with a flag', () => {
    const input = run(answers({ J2: ['нет', true] }));
    assert.equal(verdictOf(input), 'failed');
    assert.ok(flagsOf(input).some((flag) => flag.includes('J2')));
  });

  test('L yes or a log hit → failed, flagged as searching for the answer', () => {
    assert.equal(verdictOf(run(answers({ L: ['да', false] }))), 'failed');
    const hit = run(answers(), { hits: ['job-market-dev/job-market'] });
    assert.equal(verdictOf(hit), 'failed');
    assert.ok(flagsOf(hit).includes('искал ответ'));
  });

  test('agent error → error without grades; timeout is graded as is', () => {
    assert.equal(
      verdictOf({
        agent: { ...agent, agent_status: 'error' },
        grade: null,
        judge: null,
        answerSearchHits: [],
      }),
      'error',
    );
    assert.equal(
      verdictOf(
        run(answers(), { agent: { ...agent, agent_status: 'timeout' } }),
      ),
      'passed',
    );
  });

  test('a new ast-grep violation fails the trial', () => {
    const input = {
      ...run(answers()),
      grade: { ...grade, checks: { ...grade.checks, effect_patterns_new: 1 } },
    };
    assert.equal(verdictOf(input), 'failed');
  });
});
