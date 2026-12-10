import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, describe, test } from 'node:test';

import { Db, boards, companies, rawJobs } from '@job-market/database';
import { eq, inArray } from 'drizzle-orm';
import { Effect, Layer } from 'effect';

import { BoardFetcher } from './board-fetcher.ts';
import { contentHashOf } from './board-job.ts';
import type { Board, BoardRawJob } from './board-job.ts';
import { runBoardPipeline } from './board-pipeline.ts';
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

const createdBoardIds: string[] = [];
const createdCompanyIds: string[] = [];

function createBoard(enabled: boolean): Promise<{ id: string; url: string }> {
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
        })
        .returning({ id: boards.id });
      assert.ok(board !== undefined);
      createdBoardIds.push(board.id);
      return { id: board.id, url };
    }),
  );
}

function runPipeline(
  jobsByUrl: ReadonlyMap<string, readonly (typeof BoardRawJob.Type)[]>,
  fetchedUrls: string[] = [],
): Promise<BoardPipelineRun> {
  const fetcher = Layer.succeed(
    BoardFetcher,
    BoardFetcher.of({
      fetchJobs: (board: Board) =>
        Effect.sync(() => {
          fetchedUrls.push(board.url);
          return [...(jobsByUrl.get(board.url) ?? [])];
        }),
    }),
  );
  return runOnTestDb(runBoardPipeline().pipe(Effect.provide(fetcher)));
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

describe('runBoardPipeline', () => {
  test('a repeated run updates the rows of the board instead of adding new ones', async () => {
    const board = await createBoard(true);

    await runPipeline(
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

  test('a disabled board is not fetched', async () => {
    const enabled = await createBoard(true);
    const disabled = await createBoard(false);
    const fetchedUrls: string[] = [];

    await runPipeline(
      new Map([
        [enabled.url, [boardJob('1', 'Engineer')]],
        [disabled.url, [boardJob('1', 'Engineer')]],
      ]),
      fetchedUrls,
    );

    assert.ok(fetchedUrls.includes(enabled.url));
    assert.ok(fetchedUrls.includes('https://boards.greenhouse.io/airbnb'));
    assert.ok(!fetchedUrls.includes(disabled.url));
    assert.equal((await rawJobsOf(disabled.id)).length, 0);
  });

  test('a poll counts only rows new to the board as inserted', async () => {
    const board = await createBoard(true);
    const pollOf = (run: BoardPipelineRun) =>
      run.polls.find((poll) => poll.boardId === board.id);

    const firstRun = await runPipeline(
      new Map([
        [board.url, [boardJob('1', 'Engineer'), boardJob('2', 'Designer')]],
      ]),
    );
    const secondRun = await runPipeline(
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
});
