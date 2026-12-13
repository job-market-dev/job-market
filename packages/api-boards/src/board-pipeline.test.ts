import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, describe, test } from 'node:test';

import { Db, boards, companies, rawJobs } from '@job-market/database';
import { eq, inArray } from 'drizzle-orm';
import { Effect, Layer } from 'effect';
import { TestClock } from 'effect/testing';

import { BoardFetcher } from './board-fetcher.ts';
import { BoardFetchError, contentHashOf } from './board-job.ts';
import type { Board, BoardRawJob } from './board-job.ts';
import { claimDueBoards, runBoardPipeline } from './board-pipeline.ts';
import type { BoardPipelineRun } from './board-pipeline.ts';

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

function runOnTestDb<A, E>(effect: Effect.Effect<A, E, Db>): Promise<A> {
  return Effect.runPromise(effect.pipe(Effect.provide(Db.layer)));
}

const NOW = new Date('2000-01-01T00:00:00Z');
const DAY_MS = 24 * 60 * 60 * 1000;

function minutesFrom(time: Date, minutes: number): Date {
  return new Date(time.getTime() + minutes * 60 * 1000);
}

function runAt<A, E>(time: Date, effect: Effect.Effect<A, E, Db>): Promise<A> {
  return runOnTestDb(
    TestClock.setTime(time.getTime()).pipe(
      Effect.andThen(effect),
      Effect.provide(TestClock.layer()),
    ),
  );
}

const createdBoardIds: string[] = [];
const createdCompanyIds: string[] = [];

type TestBoard = {
  readonly enabled?: boolean;
  readonly nextRunAt?: Date;
  readonly intervalMinutes?: number;
};

function createBoard({
  enabled = true,
  nextRunAt = minutesFrom(NOW, -60),
  intervalMinutes = 1440,
}: TestBoard = {}): Promise<{ id: string; url: string }> {
  return runOnTestDb(
    Effect.gen(function* () {
      const db = yield* Db;
      const url = `https://boards.greenhouse.io/test-${randomUUID()}`;
      const [company] = yield* db
        .insert(companies)
        .values({ name: 'Test company' })
        .returning({ id: companies.id });
      assert.ok(company !== undefined);
      createdCompanyIds.push(company.id);
      const [board] = yield* db
        .insert(boards)
        .values({
          provider: 'greenhouse',
          url,
          name: 'Test board',
          companyId: company.id,
          enabled,
          nextRunAt,
          intervalMinutes,
        })
        .returning({ id: boards.id });
      assert.ok(board !== undefined);
      createdBoardIds.push(board.id);
      return { id: board.id, url };
    }),
  );
}

function runPipeline(
  time: Date,
  jobsByUrl: ReadonlyMap<string, readonly (typeof BoardRawJob.Type)[]>,
  failingUrls: ReadonlySet<string> = new Set(),
): Promise<BoardPipelineRun> {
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

function nextRunAtOf(boardId: string) {
  return runOnTestDb(
    Effect.gen(function* () {
      const db = yield* Db;
      const [board] = yield* db
        .select({ nextRunAt: boards.nextRunAt })
        .from(boards)
        .where(eq(boards.id, boardId));
      assert.ok(board !== undefined);
      return board.nextRunAt;
    }),
  );
}

function rawJobsOf(boardId: string) {
  return runOnTestDb(
    Effect.gen(function* () {
      const db = yield* Db;
      return yield* db
        .select()
        .from(rawJobs)
        .where(eq(rawJobs.boardId, boardId))
        .orderBy(rawJobs.externalId);
    }),
  );
}

afterEach(() =>
  runOnTestDb(
    Effect.gen(function* () {
      const db = yield* Db;
      if (createdBoardIds.length > 0)
        yield* db
          .update(boards)
          .set({ enabled: false })
          .where(inArray(boards.id, createdBoardIds));
    }),
  ),
);

after(() =>
  runOnTestDb(
    Effect.gen(function* () {
      const db = yield* Db;
      if (createdBoardIds.length > 0) {
        yield* db
          .delete(rawJobs)
          .where(inArray(rawJobs.boardId, createdBoardIds));
        yield* db.delete(boards).where(inArray(boards.id, createdBoardIds));
      }
      if (createdCompanyIds.length > 0)
        yield* db
          .delete(companies)
          .where(inArray(companies.id, createdCompanyIds));
    }),
  ),
);

describe('claimDueBoards', () => {
  test('claims the most overdue enabled boards up to the limit and moves them by their interval', async () => {
    const disabled = await createBoard({
      enabled: false,
      nextRunAt: minutesFrom(NOW, -300),
    });
    const oldest = await createBoard({
      nextRunAt: minutesFrom(NOW, -200),
      intervalMinutes: 60,
    });
    const older = await createBoard({
      nextRunAt: minutesFrom(NOW, -100),
      intervalMinutes: 1440,
    });
    const overLimit = await createBoard({ nextRunAt: minutesFrom(NOW, -50) });
    const notDue = await createBoard({ nextRunAt: minutesFrom(NOW, 1) });

    const claimed = await runAt(NOW, claimDueBoards(2));

    assert.deepEqual(
      claimed.map((board) => board.id).toSorted(),
      [oldest.id, older.id].toSorted(),
    );
    assert.deepEqual(
      await Promise.all(
        [oldest, older, overLimit, notDue, disabled].map((board) =>
          nextRunAtOf(board.id),
        ),
      ),
      [
        minutesFrom(NOW, 60),
        minutesFrom(NOW, 1440),
        minutesFrom(NOW, -50),
        minutesFrom(NOW, 1),
        minutesFrom(NOW, -300),
      ],
    );

    const rest = await runAt(NOW, claimDueBoards(2));
    assert.deepEqual(
      rest.map((board) => board.id),
      [overLimit.id],
    );
  });

  test('concurrent claims return disjoint boards', async () => {
    const due = await Promise.all(
      [-40, -30, -20, -10].map((minutes) =>
        createBoard({ nextRunAt: minutesFrom(NOW, minutes) }),
      ),
    );

    const [first, second] = await runAt(
      NOW,
      Effect.all([claimDueBoards(3), claimDueBoards(3)], { concurrency: 2 }),
    );

    const firstIds = first.map((board) => board.id);
    const secondIds = second.map((board) => board.id);
    assert.deepEqual(
      firstIds.filter((id) => secondIds.includes(id)),
      [],
    );
    assert.deepEqual(
      [...firstIds, ...secondIds].toSorted(),
      due.map((board) => board.id).toSorted(),
    );
  });
});

describe('runBoardPipeline', () => {
  test('a repeated run updates the rows of the board instead of adding new ones', async () => {
    const board = await createBoard();

    await runPipeline(
      NOW,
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
          .where(eq(rawJobs.id, firstRun[0]?.id ?? ''));
      }),
    );

    const renamed = boardJob('1', 'Senior Engineer');
    await runPipeline(
      new Date(NOW.getTime() + DAY_MS),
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
    const board = await createBoard();
    const pollOf = (run: BoardPipelineRun) =>
      run.polls.find((poll) => poll.boardId === board.id);

    const firstRun = await runPipeline(
      NOW,
      new Map([
        [board.url, [boardJob('1', 'Engineer'), boardJob('2', 'Designer')]],
      ]),
    );
    const secondRun = await runPipeline(
      new Date(NOW.getTime() + DAY_MS),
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
  });

  test('a failed board is counted and does not stop the other boards', async () => {
    const failing = await createBoard({ nextRunAt: minutesFrom(NOW, -20) });
    const healthy = await createBoard({ nextRunAt: minutesFrom(NOW, -10) });

    const run = await runPipeline(
      NOW,
      new Map([[healthy.url, [boardJob('1', 'Engineer')]]]),
      new Set([failing.url]),
    );

    assert.equal(run.failedBoards, 1);
    assert.deepEqual(
      run.polls.map((poll) => [poll.boardId, poll.inserted]),
      [[healthy.id, 1]],
    );
    assert.equal((await rawJobsOf(healthy.id)).length, 1);
    assert.deepEqual(await nextRunAtOf(failing.id), minutesFrom(NOW, 1440));
  });
});
