import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Vacancies } from '@job-market/vacancies';
import { EffectDrizzleQueryError } from 'drizzle-orm/effect-core';
import { Cause, Effect, Layer } from 'effect';

import { Queue } from '../../parser/queue.ts';
import { runInRolledBackTransaction } from '../../spec/db.test-utils.ts';
import { providerVacanciesOf } from '../../spec/provider-vacancy.test-utils.ts';
import {
  NOW,
  boardOf,
  createDueBoard,
  pollsOf,
  runAt,
} from '../../spec/schedule.test-utils.ts';
import { pollWith, twoJobs } from './board-poll.test-utils.ts';

describe('Scheduler.poll при ошибках записи', () => {
  test('Ошибка базы при записи вакансий — итог failed в истории', async () => {
    const vacancies = Layer.succeed(
      Vacancies.Vacancies,
      Vacancies.Vacancies.of({
        loadOccupationLeaves: () => Effect.die('not used'),
        list: () => Effect.die('not used'),
        facets: () => Effect.die('not used'),
        save: () => Effect.die('not used'),
        close: () =>
          Effect.fail(
            new EffectDrizzleQueryError({
              query: 'update vacancies',
              params: [],
              cause: new Error('connection lost'),
            }),
          ),
        reopen: () => Effect.die('not used'),
        reindexSearch: () => Effect.die('not used'),
      }),
    );

    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId } = yield* createDueBoard();

        const { report, sent } = yield* runAt(
          NOW,
          pollWith(() => twoJobs, boardId, { vacancies }),
        );

        assert.deepEqual(report, {
          status: 'failed',
          error: 'Error: connection lost',
        });
        assert.deepEqual(
          (yield* pollsOf(boardId)).map((poll) => [poll.status, poll.error]),
          [['failed', 'Error: connection lost']],
        );
        assert.deepEqual(yield* providerVacanciesOf(boardId), []);
        assert.deepEqual(sent, []);
        assert.equal((yield* boardOf(boardId)).consecutiveFailures, 1);
      }),
    );
  });

  test('Ошибка отправки в очередь разбора валит poll без истории', async () => {
    const queue = Layer.succeed(
      Queue,
      Queue.of({
        send: () => Effect.fail(new Cause.UnknownError('queue is down')),
      }),
    );

    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId } = yield* createDueBoard();
        const before = yield* boardOf(boardId);

        const error = yield* runAt(
          NOW,
          pollWith(() => twoJobs, boardId, { queue }),
        ).pipe(Effect.flip);

        assert.ok(Cause.isUnknownError(error));
        assert.deepEqual(yield* pollsOf(boardId), []);
        const board = yield* boardOf(boardId);
        assert.equal(board.consecutiveFailures, before.consecutiveFailures);
        assert.deepEqual(board.nextRunAt, before.nextRunAt);
      }),
    );
  });
});
