import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';

import { Effect } from 'effect';

import { runInRolledBackTransaction } from '../../spec/db.test-utils.ts';
import {
  createBoardWithVacancies,
  providerVacanciesOf,
} from '../../spec/provider-vacancy.test-utils.ts';
import {
  NOW,
  boardOf,
  createDueBoard,
  minutesFrom,
  pollsOf,
  runAt,
} from '../../spec/schedule.test-utils.ts';
import { notFound, pollWith, twoJobs } from './board-poll.test-utils.ts';

describe('Scheduler.poll', () => {
  test('С3. Сообщение опрашивает одну доску', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId } = yield* createDueBoard({ intervalMinutes: 360 });

        const { report, sent } = yield* runAt(
          NOW,
          pollWith(() => twoJobs, boardId),
        );

        assert.deepEqual(report, {
          status: 'ok',
          fetched: 2,
          inserted: 2,
          changed: 0,
          closed: 0,
          queued: 2,
        });
        const rows = yield* providerVacanciesOf(boardId);
        assert.deepEqual(
          rows.map((row) => [row.externalId, row.status]),
          [
            ['1', 'pending'],
            ['2', 'pending'],
          ],
        );
        assert.deepEqual(
          sent.map((message) => message.providerVacancyId).toSorted(),
          rows.map((row) => row.id).toSorted(),
        );
        const polls = yield* pollsOf(boardId);
        assert.deepEqual(
          polls.map((poll) => ({
            status: poll.status,
            startedAt: poll.startedAt,
            finishedAt: poll.finishedAt,
            fetched: poll.fetched,
            inserted: poll.inserted,
            changed: poll.changed,
            closed: poll.closed,
            queued: poll.queued,
            error: poll.error,
          })),
          [
            {
              status: 'ok',
              startedAt: NOW,
              finishedAt: NOW,
              fetched: 2,
              inserted: 2,
              changed: 0,
              closed: 0,
              queued: 2,
              error: null,
            },
          ],
        );
        const board = yield* boardOf(boardId);
        assert.deepEqual(board.nextRunAt, minutesFrom(NOW, 360));
        assert.equal(board.consecutiveFailures, 0);
        assert.deepEqual(board.lastSuccessAt, NOW);
        assert.deepEqual(board.lastFetchedAt, NOW);
      }),
    );
  });

  test('С4. Сбой одной доски не мешает другой', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const failing = yield* createBoardWithVacancies(['Old role'], {
          nextRunAt: minutesFrom(NOW, -60),
        });
        const healthy = yield* createDueBoard();
        const answer = (boardUrl: string) =>
          boardUrl === failing.url ? notFound : twoJobs;

        const failed = yield* runAt(NOW, pollWith(answer, failing.boardId));
        const ok = yield* runAt(NOW, pollWith(answer, healthy.boardId));

        assert.equal(failed.report.status, 'failed');
        assert.deepEqual(
          (yield* pollsOf(failing.boardId)).map((poll) => [
            poll.status,
            /404/u.test(poll.error ?? ''),
          ]),
          [['failed', true]],
        );
        const failingBoard = yield* boardOf(failing.boardId);
        assert.equal(failingBoard.consecutiveFailures, 1);
        assert.match(failingBoard.lastError ?? '', /404/u);
        assert.equal(failingBoard.lastSuccessAt, null);
        assert.deepEqual(
          (yield* providerVacanciesOf(failing.boardId)).map(
            (row) => row.closedAt,
          ),
          [null],
        );

        assert.equal(ok.report.status, 'ok');
        assert.equal((yield* providerVacanciesOf(healthy.boardId)).length, 2);
        assert.deepEqual(
          (yield* pollsOf(healthy.boardId)).map((poll) => poll.status),
          ['ok'],
        );
      }),
    );
  });

  test('С5. Пауза после сбоев растёт', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId } = yield* createDueBoard({ intervalMinutes: 360 });
        const pauses: number[] = [];
        let time = NOW;

        for (let attempt = 0; attempt < 8; attempt += 1) {
          yield* runAt(
            time,
            pollWith(() => notFound, boardId),
          );
          const { nextRunAt } = yield* boardOf(boardId);
          pauses.push((nextRunAt.getTime() - time.getTime()) / 60_000);
          time = nextRunAt;
        }

        assert.deepEqual(pauses, [30, 60, 120, 240, 480, 960, 1440, 1440]);
        assert.equal((yield* boardOf(boardId)).consecutiveFailures, 8);
        assert.deepEqual(
          (yield* pollsOf(boardId)).map((poll) => poll.status),
          Array.from({ length: 8 }, () => 'failed'),
        );
      }),
    );
  });

  test('С6. Удачный опрос снимает паузу', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId } = yield* createDueBoard({
          intervalMinutes: 360,
          consecutiveFailures: 3,
          lastError: 'offline',
        });

        yield* runAt(
          NOW,
          pollWith(() => twoJobs, boardId),
        );

        const board = yield* boardOf(boardId);
        assert.equal(board.consecutiveFailures, 0);
        assert.equal(board.lastError, null);
        assert.deepEqual(board.lastSuccessAt, NOW);
        assert.deepEqual(board.nextRunAt, minutesFrom(NOW, 360));
      }),
    );
  });

  test('С8. Выключенная или удалённая доска пропускается', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId } = yield* createDueBoard({ enabled: false });
        const before = yield* boardOf(boardId);

        const disabled = yield* runAt(
          NOW,
          pollWith(() => twoJobs, boardId),
        );
        const missing = yield* runAt(
          NOW,
          pollWith(() => twoJobs, randomUUID()),
        );

        assert.deepEqual(disabled.report, { status: 'skipped' });
        assert.deepEqual(missing.report, { status: 'skipped' });
        assert.deepEqual([...disabled.requests, ...missing.requests], []);
        assert.deepEqual(yield* pollsOf(boardId), []);
        assert.deepEqual(yield* boardOf(boardId), before);
      }),
    );
  });
});
