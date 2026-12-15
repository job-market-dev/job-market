import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';

import { Db, boards, rawJobs } from '@job-market/database';
import { inArray } from 'drizzle-orm';
import { Effect, Layer } from 'effect';
import { TestClock } from 'effect/testing';

import { BoardFetcher } from './board-fetcher.ts';
import { BoardFetchError, contentHashOf } from './board-job.ts';
import type { BoardRawJob } from './board-job.ts';
import { claimDueBoards, runBoardPipeline } from './board-pipeline.ts';
import {
  createBoard,
  deleteCreatedBoards,
  rawJobsOf,
  runOnTestDb,
} from './raw-job.test-utils.ts';

const MIDNIGHT = new Date('2000-01-01T00:00:00Z');

function minutesAfterMidnight(minutes: number): Date {
  return new Date(MIDNIGHT.getTime() + minutes * 60_000);
}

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

function atTime<A, E>(now: Date, effect: Effect.Effect<A, E, Db>): Promise<A> {
  return runOnTestDb(
    Effect.gen(function* () {
      yield* TestClock.setTime(now.getTime());
      return yield* effect;
    }).pipe(Effect.provide(TestClock.layer())),
  );
}

function nextRunAtOf(boardIds: readonly string[]) {
  return runOnTestDb(
    Effect.gen(function* () {
      const db = yield* Db;
      const rows = yield* db
        .select({ id: boards.id, nextRunAt: boards.nextRunAt })
        .from(boards)
        .where(inArray(boards.id, [...boardIds]));
      return new Map(rows.map((row) => [row.id, row.nextRunAt.toISOString()]));
    }),
  );
}

function runPipeline(
  now: Date,
  jobsByUrl: ReadonlyMap<string, readonly (typeof BoardRawJob.Type)[]>,
  failingUrls: ReadonlySet<string> = new Set(),
) {
  const fetcher = Layer.succeed(
    BoardFetcher,
    BoardFetcher.of({
      fetchJobs: (board) =>
        failingUrls.has(board.url)
          ? Effect.fail(
              new BoardFetchError({
                provider: board.provider,
                url: board.url,
                cause: new Error('board is down'),
              }),
            )
          : Effect.succeed([...(jobsByUrl.get(board.url) ?? [])]),
    }),
  );
  return atTime(now, runBoardPipeline().pipe(Effect.provide(fetcher)));
}

const sortedIds = (rows: readonly { readonly id: string }[]) =>
  rows.map((row) => row.id).toSorted();

afterEach(deleteCreatedBoards);

describe('claimDueBoards', () => {
  test('claims enabled due boards oldest first up to the limit and moves them by their interval', async () => {
    const oldest = await createBoard({ nextRunAt: minutesAfterMidnight(0) });
    const hourly = await createBoard({
      nextRunAt: minutesAfterMidnight(30),
      intervalMinutes: 60,
    });
    const beyondLimit = await createBoard({
      nextRunAt: minutesAfterMidnight(60),
    });
    const notDue = await createBoard({ nextRunAt: minutesAfterMidnight(180) });
    const disabled = await createBoard({
      nextRunAt: minutesAfterMidnight(0),
      enabled: false,
    });

    const claimed = await atTime(minutesAfterMidnight(120), claimDueBoards(2));

    assert.deepEqual(sortedIds(claimed), [oldest.id, hourly.id].toSorted());
    assert.deepEqual(
      await nextRunAtOf([
        oldest.id,
        hourly.id,
        beyondLimit.id,
        notDue.id,
        disabled.id,
      ]),
      new Map([
        [oldest.id, minutesAfterMidnight(120 + 1440).toISOString()],
        [hourly.id, minutesAfterMidnight(120 + 60).toISOString()],
        [beyondLimit.id, minutesAfterMidnight(60).toISOString()],
        [notDue.id, minutesAfterMidnight(180).toISOString()],
        [disabled.id, minutesAfterMidnight(0).toISOString()],
      ]),
    );
  });

  test('two concurrent claims take disjoint boards', async () => {
    const dueBoards = await Promise.all(
      [0, 1, 2, 3].map((minutes) =>
        createBoard({ nextRunAt: minutesAfterMidnight(minutes) }),
      ),
    );

    const [first, second] = await atTime(
      minutesAfterMidnight(60),
      Effect.all([claimDueBoards(2), claimDueBoards(2)], { concurrency: 2 }),
    );

    assert.deepEqual(sortedIds([...first, ...second]), sortedIds(dueBoards));
  });
});

describe('runBoardPipeline', () => {
  test('a repeated run updates the rows of the board instead of adding new ones', async () => {
    const board = await createBoard({ nextRunAt: MIDNIGHT });

    await runPipeline(
      MIDNIGHT,
      new Map([
        [board.url, [boardJob('1', 'Engineer'), boardJob('2', 'Designer')]],
      ]),
    );
    const firstRun = await rawJobsOf(board.id);
    assert.deepEqual(
      firstRun.map((row) => [row.externalId, row.title, row.status]),
      [
        ['1', 'Engineer', 'pending'],
        ['2', 'Designer', 'pending'],
      ],
    );

    await runOnTestDb(
      Effect.gen(function* () {
        const db = yield* Db;
        yield* db
          .update(rawJobs)
          .set({ status: 'failed', attempts: 5, lastError: 'model timeout' })
          .where(inArray(rawJobs.id, [firstRun[0]?.id ?? '']));
      }),
    );

    const renamed = boardJob('1', 'Senior Engineer');
    await runPipeline(
      minutesAfterMidnight(1440),
      new Map([[board.url, [renamed, boardJob('2', 'Designer')]]]),
    );
    const secondRun = await rawJobsOf(board.id);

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
  });

  test('a poll counts only rows new to the board as inserted', async () => {
    const board = await createBoard({ nextRunAt: MIDNIGHT });

    const firstRun = await runPipeline(
      MIDNIGHT,
      new Map([
        [board.url, [boardJob('1', 'Engineer'), boardJob('2', 'Designer')]],
      ]),
    );
    const secondRun = await runPipeline(
      minutesAfterMidnight(1440),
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
      [firstRun, secondRun].map((run) => [
        run.polls[0]?.fetched,
        run.polls[0]?.inserted,
      ]),
      [
        [2, 2],
        [3, 1],
      ],
    );
  });

  test('a failed board is counted, waits for its next run and does not stop the other boards', async () => {
    const failing = await createBoard({ nextRunAt: MIDNIGHT });
    const working = await createBoard({ nextRunAt: MIDNIGHT });

    const run = await runPipeline(
      MIDNIGHT,
      new Map([[working.url, [boardJob('1', 'Engineer')]]]),
      new Set([failing.url]),
    );

    assert.deepEqual(
      [run.boards, run.failedBoards, run.fetched, run.inserted],
      [1, 1, 1, 1],
    );
    assert.equal((await rawJobsOf(working.id)).length, 1);
    assert.equal(
      (await nextRunAtOf([failing.id])).get(failing.id),
      minutesAfterMidnight(1440).toISOString(),
    );
  });
});
