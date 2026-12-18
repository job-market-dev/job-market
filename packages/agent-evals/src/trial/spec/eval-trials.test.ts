import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Effect, Layer } from 'effect';

import { EvalRuns } from '../../run/eval-runs.ts';
import { runInRolledBackTransaction } from '../../spec/db.test-utils.ts';
import {
  configFixture,
  recordFixture,
  resultFixture,
} from '../../spec/fixtures.test-utils.ts';
import { EvalTrials } from '../eval-trials.ts';

const services = Layer.mergeAll(
  EvalRuns.layerWithoutDependencies,
  EvalTrials.layerWithoutDependencies,
);

const withTrials = <A, E>(body: Effect.Effect<A, E, EvalRuns | EvalTrials>) =>
  runInRolledBackTransaction(body.pipe(Effect.provide(Layer.fresh(services))));

describe('EvalTrials', () => {
  test('a trial goes from the queue through running to its result', () =>
    withTrials(
      Effect.gen(function* () {
        const runs = yield* EvalRuns;
        const trials = yield* EvalTrials;
        const runId = yield* runs.create({
          goal: '',
          tasks: ['138'],
          configs: [configFixture('current')],
          repeats: 2,
          baselineConfig: null,
        });
        const keys = [1, 2].map((repeat) => ({
          task: '138',
          config: 'current',
          repeat,
        }));
        yield* trials.queue(runId, keys);
        yield* trials.start(
          runId,
          { task: '138', config: 'current', repeat: 1 },
          'https://job/1',
        );
        const listed = yield* trials.listByRun(runId);
        assert.deepEqual(
          listed.map((trial) => trial.status),
          ['running', 'queued'],
        );
        yield* trials.record(
          runId,
          recordFixture(resultFixture({ verdict: 'failed' })),
          'https://job/1',
        );
        const [first] = yield* trials.listByRun(runId);
        assert.equal(first?.verdict, 'failed');
        const detail = yield* trials.get(first.id);
        assert.equal(detail?.files[0]?.after, '2\n');
        assert.equal(detail.outputs?.tests, 't');
        const counts = yield* trials.countsByRun([runId]);
        assert.equal(
          counts.reduce((total, row) => total + row.count, 0),
          2,
        );
        assert.equal(yield* trials.closeUnfinished(runId), 1);
        const closed = yield* trials.listByRun(runId);
        assert.deepEqual(
          closed.map((trial) => trial.verdict),
          ['failed', 'error'],
        );
      }),
    ));
});
