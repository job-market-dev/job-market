import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';

import { Db, rawJobs } from '@job-market/database';
import { eq } from 'drizzle-orm';
import { Effect, Layer } from 'effect';

import { BoardFetcher } from './board-fetcher.ts';
import { BoardFetchError, contentHashOf } from './board-job.ts';
import type { Board, BoardRawJob } from './board-job.ts';
import { BOARDS_PER_RUN, runBoardPipeline } from './board-pipeline.ts';
import type { BoardPipelineRun } from './board-pipeline.ts';
import {
  DAY,
  MINUTE,
  NOW,
  createBoard,
  deleteCreatedBoards,
  nextRunAtOf,
  runAt,
  runOnTestDb,
} from './board-schedule.test-utils.ts';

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

afterEach(deleteCreatedBoards);

function testFetcher(
  jobsByUrl: ReadonlyMap<string, readonly (typeof BoardRawJob.Type)[]>,
  fetchedUrls: string[],
  failingUrls: ReadonlySet<string>,
) {
  return Layer.succeed(
    BoardFetcher,
    BoardFetcher.of({
      fetchJobs: (board: Board) =>
        Effect.suspend(() => {
          fetchedUrls.push(board.url);
          if (failingUrls.has(board.url))
            return Effect.fail(
              new BoardFetchError({
                provider: board.provider,
                url: board.url,
                cause: 'board is down',
              }),
            );
          return Effect.succeed([...(jobsByUrl.get(board.url) ?? [])]);
        }),
    }),
  );
}

function runPipeline(
  timeMs: number,
  jobsByUrl: ReadonlyMap<string, readonly (typeof BoardRawJob.Type)[]>,
  {
    fetchedUrls = [],
    failingUrls = new Set(),
  }: {
    readonly fetchedUrls?: string[];
    readonly failingUrls?: ReadonlySet<string>;
  } = {},
): Promise<BoardPipelineRun> {
  return runAt(
    timeMs,
    runBoardPipeline().pipe(
      Effect.provide(testFetcher(jobsByUrl, fetchedUrls, failingUrls)),
    ),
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

describe('runBoardPipeline', () => {
  test('polls only the due boards, no more than the per-run limit', async () => {
    const due = await Promise.all(
      Array.from({ length: BOARDS_PER_RUN + 1 }, (_, i) =>
        createBoard({ nextRunAt: NOW - (i + 1) * MINUTE }),
      ),
    );
    const notDue = await createBoard({ nextRunAt: NOW + MINUTE });
    const fetchedUrls: string[] = [];

    const run = await runPipeline(NOW, new Map(), { fetchedUrls });

    const newestDue = due[0];
    assert.ok(newestDue !== undefined);
    assert.equal(run.boards, BOARDS_PER_RUN);
    assert.deepEqual(
      fetchedUrls.toSorted(),
      due
        .slice(1)
        .map((board) => board.url)
        .toSorted(),
    );
    assert.ok(!fetchedUrls.includes(notDue.url));
    assert.equal(await nextRunAtOf(newestDue.id), NOW - MINUTE);
  });

  test('a failed board is counted and the other boards are still polled', async () => {
    const failing = await createBoard({ nextRunAt: NOW - 2 * MINUTE });
    const healthy = await createBoard({ nextRunAt: NOW - MINUTE });

    const run = await runPipeline(
      NOW,
      new Map([[healthy.url, [boardJob('1', 'Engineer')]]]),
      { failingUrls: new Set([failing.url]) },
    );

    assert.deepEqual(
      [run.boards, run.failed, run.fetched, run.inserted],
      [2, 1, 1, 1],
    );
    assert.deepEqual(
      run.polls.map((poll) => poll.boardId),
      [healthy.id],
    );
    assert.equal((await rawJobsOf(healthy.id)).length, 1);
    assert.equal(await nextRunAtOf(failing.id), NOW + DAY);
  });

  test('a board is polled again only after its interval', async () => {
    const board = await createBoard({ nextRunAt: NOW });
    const fetchedUrls: string[] = [];

    await runPipeline(NOW, new Map(), { fetchedUrls });
    await runPipeline(NOW + DAY - MINUTE, new Map(), { fetchedUrls });
    await runPipeline(NOW + DAY, new Map(), { fetchedUrls });

    assert.deepEqual(fetchedUrls, [board.url, board.url]);
  });

  test('a repeated run updates the rows of the board instead of adding new ones', async () => {
    const board = await createBoard({ nextRunAt: NOW });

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
      NOW + DAY,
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
    const board = await createBoard({ nextRunAt: NOW });
    const pollOf = (run: BoardPipelineRun) =>
      run.polls.find((poll) => poll.boardId === board.id);

    const firstRun = await runPipeline(
      NOW,
      new Map([
        [board.url, [boardJob('1', 'Engineer'), boardJob('2', 'Designer')]],
      ]),
    );
    const secondRun = await runPipeline(
      NOW + DAY,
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
