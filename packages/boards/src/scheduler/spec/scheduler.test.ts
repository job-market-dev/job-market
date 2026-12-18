import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Effect } from 'effect';

import { runInRolledBackTransaction } from '../../spec/db.test-utils.ts';
import {
  NOW,
  boardOf,
  createDueBoard,
  minutesFrom,
  runAt,
} from '../../spec/schedule.test-utils.ts';
import { Scheduler } from '../scheduler.ts';
import { schedulerWith, twoJobs } from './board-poll.test-utils.ts';

describe('Scheduler.run', () => {
  test('С2. Крон только ставит доски в очередь', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const due = yield* Effect.forEach(
          [-30, -20, -10],
          (minutes) => createDueBoard({ nextRunAt: minutesFrom(NOW, minutes) }),
          { concurrency: 1 },
        );
        const disabled = yield* createDueBoard({ enabled: false });
        const notDue = yield* createDueBoard({
          nextRunAt: minutesFrom(NOW, 10),
        });
        const { scheduler, requests, sent, sentBoards } = schedulerWith(
          () => twoJobs,
        );

        const run = yield* runAt(
          NOW,
          Scheduler.use((service) => service.run()).pipe(
            Effect.provide(scheduler),
          ),
        );

        assert.deepEqual(run, { queued: 3 });
        assert.deepEqual(
          sentBoards.map((message) => message.boardId).toSorted(),
          due.map((board) => board.boardId).toSorted(),
        );
        assert.deepEqual(
          sentBoards.map((message) => message.dueAt),
          [minutesFrom(NOW, 60), minutesFrom(NOW, 60), minutesFrom(NOW, 60)],
        );
        assert.deepEqual(requests, []);
        assert.deepEqual(sent, []);
        assert.deepEqual(
          (yield* boardOf(disabled.boardId)).nextRunAt,
          minutesFrom(NOW, -60),
        );
        assert.deepEqual(
          (yield* boardOf(notDue.boardId)).nextRunAt,
          minutesFrom(NOW, 10),
        );
      }),
    );
  });

  test('С7. Потерянное сообщение не теряет доску', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId } = yield* createDueBoard({ intervalMinutes: 360 });
        const { scheduler, sentBoards } = schedulerWith(() => twoJobs);
        const runSchedulerAt = (time: Date) =>
          runAt(
            time,
            Scheduler.use((service) => service.run()).pipe(
              Effect.provide(scheduler),
            ),
          );

        const first = yield* runSchedulerAt(NOW);
        const beforeLeaseEnds = yield* runSchedulerAt(minutesFrom(NOW, 45));
        const afterLeaseEnds = yield* runSchedulerAt(minutesFrom(NOW, 60));

        assert.deepEqual(
          [first, beforeLeaseEnds, afterLeaseEnds],
          [{ queued: 1 }, { queued: 0 }, { queued: 1 }],
        );
        assert.deepEqual(sentBoards, [
          { boardId, dueAt: minutesFrom(NOW, 60) },
          { boardId, dueAt: minutesFrom(NOW, 120) },
        ]);
      }),
    );
  });
});
