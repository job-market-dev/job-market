import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Effect, Layer } from 'effect';

import { Boards } from '../board/boards.ts';
import { runInRolledBackTransaction } from '../db.test-utils.ts';
import { BoardFetchError } from '../fetcher/board-fetch-error.ts';
import { BoardFetcher } from '../fetcher/board-fetcher.ts';
import { nextRunAtOf } from '../provider-vacancy.test-utils.ts';
import {
  NOW,
  createDueBoard,
  minutesFrom,
  runAt,
} from '../schedule.test-utils.ts';
import { BoardScheduler } from './board-scheduler.ts';

function schedulerWithFetcher(failingUrls: ReadonlySet<string>) {
  const fetcher = Layer.succeed(
    BoardFetcher,
    BoardFetcher.of({
      run: (board) =>
        failingUrls.has(board.url)
          ? Effect.fail(
              new BoardFetchError({
                provider: board.provider,
                url: board.url,
                cause: new Error('offline'),
              }),
            )
          : Effect.succeed({ fetched: 2, inserted: 1, queued: 1 }),
    }),
  );
  return BoardScheduler.layerWithoutDependencies.pipe(
    Layer.provide([Boards.layerWithoutDependencies, fetcher]),
  );
}

describe('BoardScheduler.run', () => {
  test('a failed board is counted and does not stop the other boards', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const failing = yield* createDueBoard({
          nextRunAt: minutesFrom(NOW, -20),
        });
        const healthy = yield* createDueBoard({
          nextRunAt: minutesFrom(NOW, -10),
        });

        const run = yield* runAt(
          NOW,
          BoardScheduler.use((scheduler) => scheduler.run()).pipe(
            Effect.provide(schedulerWithFetcher(new Set([failing.url]))),
          ),
        );

        assert.equal(run.failedBoards, 1);
        assert.deepEqual(
          run.polls.map((poll) => [poll.boardId, poll.fetched, poll.inserted]),
          [[healthy.boardId, 2, 1]],
        );
        assert.deepEqual(
          [run.boards, run.fetched, run.inserted, run.queued],
          [1, 2, 1, 1],
        );
        assert.deepEqual(
          yield* nextRunAtOf(failing.boardId),
          minutesFrom(NOW, 1440),
        );
      }),
    );
  });
});
