import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Effect, Layer } from 'effect';
import { TestClock } from 'effect/testing';

import { BoardFetcher } from './board-fetcher.ts';
import { BoardFetchError, contentHashOf } from './board-job.ts';
import type { Board, BoardRawJob } from './board-job.ts';
import { claimDueBoards, runBoardPipeline } from './board-pipeline.ts';
import type { BoardPipelineRun } from './board-pipeline.ts';
import { runInRolledBackTransaction } from './db.test-utils.ts';
import {
  createBoardWithJobs,
  nextRunAtOf,
  rawJobsOf,
  updateRawJob,
} from './raw-job.test-utils.ts';

function boardJob(externalId: string, title: string): typeof BoardRawJob.Type {
  const fields = {
    url: `https://careers.example.com/${externalId}`,
    title,
    locations: ['Berlin, Germany'],
    content: `About ${title}`,
    publishedAt: new Date('2026-12-01T10:00:00Z'),
    expiresAt: null,
    workplace: null,
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    salaryPeriod: null,
  };
  return {
    ...fields,
    externalId,
    raw: { id: externalId },
    contentHash: contentHashOf(fields),
  };
}

const NOW = new Date('2000-01-01T00:00:00Z');

function minutesFrom(time: Date, minutes: number): Date {
  return new Date(time.getTime() + minutes * 60 * 1000);
}

const NEXT_DAY = minutesFrom(NOW, 1440);

function runAt<A, E, R>(time: Date, effect: Effect.Effect<A, E, R>) {
  return TestClock.setTime(time.getTime()).pipe(
    Effect.andThen(effect),
    Effect.provide(TestClock.layer()),
  );
}

function createBoard(schedule: Parameters<typeof createBoardWithJobs>[1] = {}) {
  return createBoardWithJobs([], {
    nextRunAt: minutesFrom(NOW, -60),
    ...schedule,
  });
}

function runPipeline(
  time: Date,
  jobsByUrl: ReadonlyMap<string, readonly (typeof BoardRawJob.Type)[]>,
  failingUrls: ReadonlySet<string> = new Set(),
) {
  const fetcher = Layer.succeed(
    BoardFetcher,
    BoardFetcher.of({
      fetchJobs: (board: Board) =>
        failingUrls.has(board.url)
          ? Effect.fail(
              new BoardFetchError({
                provider: board.provider,
                url: board.url,
                cause: new Error('offline'),
              }),
            )
          : Effect.succeed([...(jobsByUrl.get(board.url) ?? [])]),
    }),
  );
  return runAt(time, runBoardPipeline().pipe(Effect.provide(fetcher)));
}

describe('claimDueBoards', () => {
  test('claims the most overdue enabled boards up to the limit and moves them by their interval', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const disabled = yield* createBoard({
          enabled: false,
          nextRunAt: minutesFrom(NOW, -300),
        });
        const oldest = yield* createBoard({
          nextRunAt: minutesFrom(NOW, -200),
          intervalMinutes: 60,
        });
        const older = yield* createBoard({
          nextRunAt: minutesFrom(NOW, -100),
          intervalMinutes: 1440,
        });
        const overLimit = yield* createBoard({
          nextRunAt: minutesFrom(NOW, -50),
        });
        const notDue = yield* createBoard({ nextRunAt: minutesFrom(NOW, 1) });

        const claimed = yield* runAt(NOW, claimDueBoards(2));

        assert.deepEqual(
          claimed.map((board) => board.id).toSorted(),
          [oldest.boardId, older.boardId].toSorted(),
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

        const rest = yield* runAt(NOW, claimDueBoards(2));
        assert.deepEqual(
          rest.map((board) => board.id),
          [overLimit.boardId],
        );
      }),
    );
  });

  test('concurrent claims return disjoint boards', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const due = yield* Effect.forEach(
          [-40, -30, -20, -10],
          (minutes) => createBoard({ nextRunAt: minutesFrom(NOW, minutes) }),
          { concurrency: 1 },
        );

        const [first, second] = yield* runAt(
          NOW,
          Effect.all([claimDueBoards(3), claimDueBoards(3)], {
            concurrency: 2,
          }),
        );

        const firstIds = first.map((board) => board.id);
        const secondIds = second.map((board) => board.id);
        assert.deepEqual(
          firstIds.filter((id) => secondIds.includes(id)),
          [],
        );
        assert.deepEqual(
          [...firstIds, ...secondIds].toSorted(),
          due.map((board) => board.boardId).toSorted(),
        );
      }),
    );
  });
});

describe('runBoardPipeline', () => {
  test('a repeated run updates the rows of the board instead of adding new ones', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const board = yield* createBoard();

        yield* runPipeline(
          NOW,
          new Map([
            [board.url, [boardJob('1', 'Engineer'), boardJob('2', 'Designer')]],
          ]),
        );
        const firstRun = yield* rawJobsOf(board.boardId);
        assert.deepEqual(
          firstRun.map((row) => [row.externalId, row.title, row.status]),
          [
            ['1', 'Engineer', 'pending'],
            ['2', 'Designer', 'pending'],
          ],
        );

        yield* updateRawJob(firstRun[0]?.id ?? '', {
          status: 'failed',
          attempts: 5,
          lastError: 'model timeout',
        });

        const renamed = boardJob('1', 'Senior Engineer');
        yield* runPipeline(
          NEXT_DAY,
          new Map([[board.url, [renamed, boardJob('2', 'Designer')]]]),
        );
        const secondRun = yield* rawJobsOf(board.boardId);

        assert.deepEqual(
          secondRun.map((row) => row.id),
          firstRun.map((row) => row.id),
        );
        const [updated] = secondRun;
        assert.ok(updated !== undefined);
        assert.equal(updated.title, 'Senior Engineer');
        assert.equal(updated.contentHash, renamed.contentHash);
        assert.equal(updated.status, 'failed');
        assert.equal(updated.attempts, 5);
        assert.equal(updated.lastError, 'model timeout');
        assert.equal(updated.vacancyId, null);
      }),
    );
  });

  test('a poll counts only rows new to the board as inserted', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const board = yield* createBoard();
        const pollOf = (run: BoardPipelineRun) =>
          run.polls.find((poll) => poll.boardId === board.boardId);

        const firstRun = yield* runPipeline(
          NOW,
          new Map([
            [board.url, [boardJob('1', 'Engineer'), boardJob('2', 'Designer')]],
          ]),
        );
        const secondRun = yield* runPipeline(
          NEXT_DAY,
          new Map([
            [
              board.url,
              [
                boardJob('1', 'Senior Engineer'),
                boardJob('2', 'Designer'),
                boardJob('3', 'Manager'),
              ],
            ],
          ]),
        );

        assert.deepEqual(
          [pollOf(firstRun), pollOf(secondRun)].map((poll) => [
            poll?.fetched,
            poll?.inserted,
          ]),
          [
            [2, 2],
            [3, 1],
          ],
        );
      }),
    );
  });

  test('a failed board is counted and does not stop the other boards', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const failing = yield* createBoard({
          nextRunAt: minutesFrom(NOW, -20),
        });
        const healthy = yield* createBoard({
          nextRunAt: minutesFrom(NOW, -10),
        });

        const run = yield* runPipeline(
          NOW,
          new Map([[healthy.url, [boardJob('1', 'Engineer')]]]),
          new Set([failing.url]),
        );

        assert.equal(run.failedBoards, 1);
        assert.deepEqual(
          run.polls.map((poll) => [poll.boardId, poll.inserted]),
          [[healthy.boardId, 1]],
        );
        assert.equal((yield* rawJobsOf(healthy.boardId)).length, 1);
        assert.deepEqual(
          yield* nextRunAtOf(failing.boardId),
          minutesFrom(NOW, 1440),
        );
      }),
    );
  });
});
