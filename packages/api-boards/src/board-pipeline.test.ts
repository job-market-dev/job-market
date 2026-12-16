import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, describe, test } from 'node:test';

import { Db, boards, companies, rawJobs } from '@job-market/database';
import { eq, inArray } from 'drizzle-orm';
import { Cause, Effect, Layer, Logger, References } from 'effect';
import { TestClock } from 'effect/testing';

import { BoardFetcher } from './board-fetcher.ts';
import { BoardFetchError, contentHashOf } from './board-job.ts';
import type { Board, BoardRawJob } from './board-job.ts';
import { claimDueBoards, runBoardPipeline } from './board-pipeline.ts';
import type { BoardPipelineRun } from './board-pipeline.ts';

const MINUTE = 60_000;

function boardJob(
  externalId: string,
  title: string,
  content = `About ${title}`,
): typeof BoardRawJob.Type {
  const fields = {
    url: `https://careers.example.com/${externalId}`,
    title,
    locations: ['Berlin, Germany'],
    content,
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

// Доска берётся, если её `next_run_at` не позже часов теста. Каждый тест
// живёт в своём моменте раньше предыдущего: доски прошлых тестов сдвинуты
// вперёд и не берутся, а доски с настоящим `next_run_at` позже любого момента.
let lastTestTime = Date.UTC(2000, 0, 1);

function testTime(): number {
  lastTestTime -= 365 * 24 * 60 * MINUTE;
  return lastTestTime;
}

function atTime<A, E, R>(
  time: number,
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> {
  return TestClock.setTime(time).pipe(
    Effect.andThen(effect),
    Effect.provide(TestClock.layer()),
  );
}

const createdBoardIds: string[] = [];
const createdCompanyIds: string[] = [];

type BoardOptions = {
  readonly nextRunAt: number;
  readonly enabled?: boolean;
  readonly intervalMinutes?: number;
};

function createBoard({
  nextRunAt,
  enabled = true,
  intervalMinutes = 1440,
}: BoardOptions): Promise<{ id: string; url: string }> {
  const nextRunAtDate = new Date(nextRunAt);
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
          intervalMinutes,
          nextRunAt: nextRunAtDate,
        })
        .returning({ id: boards.id });
      assert.ok(board !== undefined);
      createdBoardIds.push(board.id);
      return { id: board.id, url };
    }),
  );
}

function claim(time: number, limit: number): Promise<string[]> {
  return runOnTestDb(
    atTime(time, claimDueBoards(limit)).pipe(
      Effect.map((claimed) => claimed.map((board) => board.id)),
    ),
  );
}

function nextRunAtOf(boardId: string): Promise<number> {
  return runOnTestDb(
    Effect.gen(function* () {
      const db = yield* Db;
      const [board] = yield* db
        .select({ nextRunAt: boards.nextRunAt })
        .from(boards)
        .where(eq(boards.id, boardId));
      assert.ok(board !== undefined);
      return board.nextRunAt.getTime();
    }),
  );
}

type LoggedError = {
  readonly cause: Cause.Cause<unknown>;
  readonly boardId: unknown;
};

function runPipeline(
  time: number,
  fetchJobs: (
    board: Board,
  ) => Effect.Effect<readonly (typeof BoardRawJob.Type)[], BoardFetchError>,
  loggedErrors: LoggedError[] = [],
): Promise<BoardPipelineRun> {
  const fetcher = Layer.succeed(
    BoardFetcher,
    BoardFetcher.of({
      fetchJobs: (board: Board) =>
        fetchJobs(board).pipe(Effect.map((jobs) => [...jobs])),
    }),
  );
  const errorLogger = Logger.layer([
    Logger.make(({ logLevel, cause, fiber }) => {
      if (logLevel === 'Error')
        loggedErrors.push({
          cause,
          boardId: fiber.getRef(References.CurrentLogAnnotations)['boardId'],
        });
    }),
  ]);
  return runOnTestDb(
    atTime(time, runBoardPipeline()).pipe(
      Effect.provide(Layer.merge(fetcher, errorLogger)),
    ),
  );
}

function serving(
  jobsByUrl: ReadonlyMap<string, readonly (typeof BoardRawJob.Type)[]>,
  fetchedUrls: string[] = [],
) {
  return (board: Board) =>
    Effect.sync(() => {
      fetchedUrls.push(board.url);
      return jobsByUrl.get(board.url) ?? [];
    });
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
  test('takes due boards oldest first and moves them by their interval', async () => {
    const now = testTime();
    const older = await createBoard({
      nextRunAt: now - 30 * MINUTE,
      intervalMinutes: 60,
    });
    const newer = await createBoard({ nextRunAt: now - MINUTE });
    const exact = await createBoard({ nextRunAt: now });
    const future = await createBoard({ nextRunAt: now + MINUTE });

    assert.deepEqual(await claim(now, 10), [older.id, newer.id, exact.id]);
    assert.equal(await nextRunAtOf(older.id), now + 60 * MINUTE);
    assert.equal(await nextRunAtOf(newer.id), now + 1440 * MINUTE);
    assert.equal(await nextRunAtOf(exact.id), now + 1440 * MINUTE);
    assert.equal(await nextRunAtOf(future.id), now + MINUTE);
    assert.deepEqual(await claim(now, 10), []);
  });

  test('takes no more boards than the limit, oldest first', async () => {
    const now = testTime();
    const oldest = await createBoard({ nextRunAt: now - 3 * MINUTE });
    const middle = await createBoard({ nextRunAt: now - 2 * MINUTE });
    const newest = await createBoard({ nextRunAt: now - MINUTE });

    assert.deepEqual(await claim(now, 2), [oldest.id, middle.id]);
    assert.equal(await nextRunAtOf(newest.id), now - MINUTE);
    assert.deepEqual(await claim(now, 2), [newest.id]);
  });

  test('does not take a disabled board', async () => {
    const now = testTime();
    const disabled = await createBoard({
      nextRunAt: now - MINUTE,
      enabled: false,
    });

    assert.deepEqual(await claim(now, 10), []);
    assert.equal(await nextRunAtOf(disabled.id), now - MINUTE);
  });

  test('two concurrent claims take disjoint boards', async () => {
    const now = testTime();
    const created = await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        createBoard({ nextRunAt: now - (index + 1) * MINUTE }),
      ),
    );

    const [first, second] = await Promise.all([claim(now, 4), claim(now, 4)]);

    assert.deepEqual(
      first.filter((id) => second.includes(id)),
      [],
    );
    assert.deepEqual(
      [...first, ...second].toSorted(),
      created.map((board) => board.id).toSorted(),
    );
  });
});

describe('runBoardPipeline', () => {
  test('polls only due boards and polls a board again after its interval', async () => {
    const now = testTime();
    const due = await createBoard({ nextRunAt: now, intervalMinutes: 60 });
    const later = await createBoard({ nextRunAt: now + MINUTE });
    const disabled = await createBoard({ nextRunAt: now, enabled: false });
    const jobs = new Map(
      [due, later, disabled].map((board) => [
        board.url,
        [boardJob('1', 'Engineer')],
      ]),
    );

    const fetchedUrls: string[] = [];
    await runPipeline(now, serving(jobs, fetchedUrls));
    await runPipeline(now + 30 * MINUTE, serving(jobs, fetchedUrls));
    await runPipeline(now + 60 * MINUTE, serving(jobs, fetchedUrls));

    assert.deepEqual(fetchedUrls, [due.url, later.url, due.url]);
    assert.equal((await rawJobsOf(disabled.id)).length, 0);
  });

  test('a repeated poll updates the rows of the board instead of adding new ones', async () => {
    const now = testTime();
    const board = await createBoard({ nextRunAt: now });

    await runPipeline(
      now,
      serving(
        new Map([
          [board.url, [boardJob('1', 'Engineer'), boardJob('2', 'Designer')]],
        ]),
      ),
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
    const secondRun = await runPipeline(
      now + 1440 * MINUTE,
      serving(new Map([[board.url, [renamed, boardJob('2', 'Designer')]]])),
    );
    assert.deepEqual(
      secondRun.polls.map((poll) => [
        poll.boardId,
        poll.fetched,
        poll.inserted,
      ]),
      [[board.id, 2, 0]],
    );
    const rows = await rawJobsOf(board.id);

    assert.deepEqual(
      rows.map((row) => row.id),
      firstRun.map((row) => row.id),
    );
    const [updated] = rows;
    assert.ok(updated !== undefined);
    assert.equal(updated.title, 'Senior Engineer');
    assert.equal(updated.contentHash, renamed.contentHash);
    assert.equal(updated.status, 'failed');
    assert.equal(updated.attempts, 5);
    assert.equal(updated.lastError, 'model timeout');
    assert.equal(updated.vacancyId, null);
  });

  test('a failed board is logged and counted, the other boards are polled', async () => {
    const now = testTime();
    const offline = await createBoard({ nextRunAt: now - 2 * MINUTE });
    const unwritable = await createBoard({ nextRunAt: now - MINUTE });
    const healthy = await createBoard({ nextRunAt: now });
    const loggedErrors: LoggedError[] = [];

    const run = await runPipeline(
      now,
      (board) => {
        if (board.url === offline.url)
          return Effect.fail(
            new BoardFetchError({
              provider: board.provider,
              url: board.url,
              cause: 'connection refused',
            }),
          );
        if (board.url === unwritable.url)
          return Effect.succeed([boardJob('1', 'Engineer', 'nul \u0000')]);
        return Effect.succeed([boardJob('1', 'Engineer')]);
      },
      loggedErrors,
    );

    assert.deepEqual(
      [run.boards, run.failed, run.fetched, run.inserted],
      [3, 2, 1, 1],
    );
    assert.deepEqual(
      run.polls.map((poll) => poll.boardId),
      [healthy.id],
    );
    assert.deepEqual(
      new Set(loggedErrors.map(({ boardId }) => boardId)),
      new Set([offline.id, unwritable.id]),
    );
    const offlineError = loggedErrors.find(
      ({ boardId }) => boardId === offline.id,
    );
    assert.ok(offlineError !== undefined);
    assert.ok(
      Cause.squash(offlineError.cause) instanceof BoardFetchError,
      Cause.pretty(offlineError.cause),
    );
    assert.equal((await rawJobsOf(healthy.id)).length, 1);
    assert.equal((await rawJobsOf(unwritable.id)).length, 0);
    assert.equal(await nextRunAtOf(offline.id), now + 1440 * MINUTE);
  });
});
