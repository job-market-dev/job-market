import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Effect, Layer } from 'effect';

import { runInRolledBackTransaction } from '../../spec/db.test-utils.ts';
import { configFixture } from '../../spec/fixtures.test-utils.ts';
import { TRIAL_LIMIT } from '../constants.ts';
import { RunNotAllowed } from '../errors.ts';
import { EvalRuns } from '../eval-runs.ts';
import type { NewRun } from '../schemas.ts';

const withRuns = <A, E>(body: Effect.Effect<A, E, EvalRuns>) =>
  runInRolledBackTransaction(
    body.pipe(Effect.provide(Layer.fresh(EvalRuns.layerWithoutDependencies))),
  );

const newRun = (overrides: Partial<NewRun> = {}): NewRun => ({
  goal: 'проверяю AGENTS.md',
  tasks: ['138'],
  configs: [configFixture('current'), configFixture('bare')],
  repeats: 1,
  baselineConfig: 'current',
  ...overrides,
});

describe('EvalRuns', () => {
  test('starting a run that is not in the database gives null', () =>
    withRuns(
      Effect.gen(function* () {
        const runs = yield* EvalRuns;
        assert.equal(yield* runs.start(999_999, null), null);
      }),
    ));

  test('a new run keeps config snapshots and start hands them to the workflow', () =>
    withRuns(
      Effect.gen(function* () {
        const runs = yield* EvalRuns;
        const id = yield* runs.create(newRun());
        assert.equal((yield* runs.get(id))?.status, 'queued');
        const plan = yield* runs.start(
          id,
          'https://github.com/x/actions/runs/1',
        );
        assert.notEqual(plan, null);
        assert.deepEqual(
          plan?.configs.map((config) => config.name),
          ['current', 'bare'],
        );
        const started = yield* runs.get(id);
        assert.equal(started?.status, 'running');
        assert.equal(
          started.githubRunUrl,
          'https://github.com/x/actions/runs/1',
        );
        yield* runs.addTasks(id, [
          {
            task: '138',
            issue: 136,
            title: 'Выдача',
            instruction: 'Сделай',
            base_sha: 'a'.repeat(40),
            reference_sha: 'b'.repeat(40),
            reference_files: [
              { path: 'a.ts', before: '1', after: '2', skipped: null },
            ],
          },
        ]);
        assert.equal((yield* runs.task(id, '138'))?.reference_files.length, 1);
        yield* runs.finish(id, null);
        assert.equal((yield* runs.get(id))?.status, 'finished');
      }),
    ));

  test('a second run waits until the first one ends', () =>
    withRuns(
      Effect.gen(function* () {
        const runs = yield* EvalRuns;
        const first = yield* runs.create(newRun());
        const refused = yield* runs.create(newRun()).pipe(Effect.flip);
        assert.ok(refused instanceof RunNotAllowed);
        assert.match(refused.reason, new RegExp(`#${first}`, 'u'));
        yield* runs.finish(first, 'упал');
        assert.equal((yield* runs.get(first))?.status, 'failed');
        yield* runs.create(newRun());
      }),
    ));

  test('a run over the trial limit is refused', () =>
    withRuns(
      Effect.gen(function* () {
        const runs = yield* EvalRuns;
        const tasks = Array.from({ length: TRIAL_LIMIT }, (_, index) =>
          String(index),
        );
        const refused = yield* runs
          .create(
            newRun({ tasks: [tasks[0] ?? '1', ...tasks.slice(1)], repeats: 1 }),
          )
          .pipe(Effect.flip);
        assert.ok(refused instanceof RunNotAllowed);
        assert.match(refused.reason, new RegExp(`${TRIAL_LIMIT * 2}`, 'u'));
      }),
    ));
});
