import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Effect } from 'effect';

import { runInRolledBackTransaction } from '../../spec/db.test-utils.ts';
import { nextRunAtOf } from '../../spec/provider-vacancy.test-utils.ts';
import {
  NOW,
  createDueBoard,
  minutesFrom,
  runAt,
} from '../../spec/schedule.test-utils.ts';
import { Boards } from '../boards.ts';

describe('Boards.claimDue', () => {
  test('claims the most overdue enabled boards up to the limit and moves them by their interval', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const boards = yield* Boards;
        const disabled = yield* createDueBoard({
          enabled: false,
          nextRunAt: minutesFrom(NOW, -300),
        });
        const oldest = yield* createDueBoard({
          nextRunAt: minutesFrom(NOW, -200),
          intervalMinutes: 60,
        });
        const older = yield* createDueBoard({
          nextRunAt: minutesFrom(NOW, -100),
          intervalMinutes: 1440,
        });
        const overLimit = yield* createDueBoard({
          nextRunAt: minutesFrom(NOW, -50),
        });
        const notDue = yield* createDueBoard({
          nextRunAt: minutesFrom(NOW, 1),
        });

        const claimed = yield* runAt(NOW, boards.claimDue(2));

        assert.deepEqual(
          claimed.map((board) => board.id).toSorted(),
          [oldest.boardId, older.boardId].toSorted(),
        );
        assert.deepEqual(
          claimed.map((board) => board.url).toSorted(),
          [oldest.url, older.url].toSorted(),
        );
        assert.deepEqual(
          yield* Effect.forEach(
            [oldest, older, overLimit, notDue, disabled],
            (board) => nextRunAtOf(board.boardId),
            { concurrency: 1 },
          ),
          [
            minutesFrom(NOW, 60),
            minutesFrom(NOW, 1440),
            minutesFrom(NOW, -50),
            minutesFrom(NOW, 1),
            minutesFrom(NOW, -300),
          ],
        );

        const rest = yield* runAt(NOW, boards.claimDue(2));
        assert.deepEqual(
          rest.map((board) => board.id),
          [overLimit.boardId],
        );
      }).pipe(Effect.provide(Boards.layerWithoutDependencies)),
    );
  });
});
