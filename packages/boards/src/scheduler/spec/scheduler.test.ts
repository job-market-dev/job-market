import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Effect, Layer } from 'effect';

import { Boards } from '../../board/boards.ts';
import { BoardFetchError } from '../../fetcher/errors.ts';
import { Fetcher } from '../../fetcher/fetcher.ts';
import { runInRolledBackTransaction } from '../../spec/db.test-utils.ts';
import {
  NOW,
  boardOf,
  createDueBoard,
  minutesFrom,
  runAt,
} from '../../spec/schedule.test-utils.ts';
import { Scheduler } from '../scheduler.ts';

describe('Scheduler.run', () => {
  test('polls every due board and counts a failed one without stopping the others', async () => {
    const fetcher = Layer.succeed(
      Fetcher,
      Fetcher.of({
        run: (board) =>
          board.intervalMinutes === 60
            ? Effect.fail(
                new BoardFetchError({
                  provider: board.provider,
                  url: board.url,
                  cause: new Error('offline'),
                }),
              )
            : Effect.succeed({
                fetched: 2,
                inserted: 1,
                changed: 1,
                closed: 1,
                queued: 1,
              }),
      }),
    );
    const scheduler = Scheduler.layerWithoutDependencies.pipe(
      Layer.provide([Boards.layerWithoutDependencies, fetcher]),
    );
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const failing = yield* createDueBoard({
          nextRunAt: minutesFrom(NOW, -20),
          intervalMinutes: 60,
        });
        const healthy = yield* createDueBoard({
          nextRunAt: minutesFrom(NOW, -10),
          intervalMinutes: 360,
        });

        const run = yield* runAt(
          NOW,
          Scheduler.use((service) => service.run()).pipe(
            Effect.provide(scheduler),
          ),
        );

        assert.deepEqual(run, {
          boards: 1,
          fetched: 2,
          inserted: 1,
          changed: 1,
          closed: 1,
          queued: 1,
          failedBoards: 1,
        });
        assert.deepEqual(
          (yield* boardOf(failing.boardId)).nextRunAt,
          minutesFrom(NOW, 30),
        );
        assert.deepEqual(
          (yield* boardOf(healthy.boardId)).nextRunAt,
          minutesFrom(NOW, 360),
        );
      }),
    );
  });
});
