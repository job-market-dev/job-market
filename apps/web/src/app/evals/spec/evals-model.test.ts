import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { phaseOfJob, runStatusOf } from '../evals-model.ts';

describe('runStatusOf', () => {
  test('a run that is not completed is running', () => {
    assert.equal(runStatusOf('in_progress', null), 'running');
    assert.equal(runStatusOf('queued', null), 'running');
  });

  test('a completed run maps its conclusion', () => {
    assert.equal(runStatusOf('completed', 'success'), 'done');
    assert.equal(runStatusOf('completed', 'cancelled'), 'cancelled');
    assert.equal(runStatusOf('completed', 'failure'), 'failed');
    assert.equal(runStatusOf('completed', null), 'failed');
  });
});

function step(name: string, status: string) {
  return { name, status };
}

describe('phaseOfJob', () => {
  test('a completed job is done, a waiting job is queued', () => {
    assert.equal(phaseOfJob({ status: 'completed' }), 'done');
    assert.equal(phaseOfJob({ status: 'queued' }), 'queued');
  });

  test('a running job before the agent step is in the sandbox', () => {
    assert.equal(
      phaseOfJob({
        status: 'in_progress',
        steps: [step('Set up job', 'completed'), step('Agent', 'queued')],
      }),
      'sandbox',
    );
  });

  test('the latest started step decides the phase', () => {
    assert.equal(
      phaseOfJob({
        status: 'in_progress',
        steps: [
          step('Agent', 'completed'),
          step('Tests and checks', 'completed'),
          step('Judge', 'in_progress'),
          step('Verdict', 'pending'),
        ],
      }),
      'judge',
    );
    assert.equal(
      phaseOfJob({
        status: 'in_progress',
        steps: [step('Agent', 'completed'), step('Verdict', 'in_progress')],
      }),
      'saving',
    );
  });
});
