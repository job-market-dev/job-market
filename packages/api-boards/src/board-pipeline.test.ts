import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Db, rawJobs } from '@job-market/database';
import { eq } from 'drizzle-orm';
import { Effect, Layer } from 'effect';

import { BoardFetcher } from './board-fetcher.ts';
import { contentHashOf } from './board-job.ts';
import type { Board, BoardRawJob } from './board-job.ts';
import { runBoardPipeline } from './board-pipeline.ts';
import type { BoardPipelineRun } from './board-pipeline.ts';
import { runInRolledBackTransaction } from './db.test-utils.ts';
import { createBoardWithJobs, rawJobsOf } from './raw-job.test-utils.ts';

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

function runPipeline(
  jobsByUrl: ReadonlyMap<string, readonly (typeof BoardRawJob.Type)[]>,
  fetchedUrls: string[] = [],
) {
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
  return runBoardPipeline().pipe(Effect.provide(fetcher));
}

describe('runBoardPipeline', () => {
  test('a repeated run updates the rows of the board instead of adding new ones', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const board = yield* createBoardWithJobs([]);

        yield* runPipeline(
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

        const db = yield* Db;
        yield* db
          .update(rawJobs)
          .set({ status: 'failed', attempts: 5, lastError: 'model timeout' })
          .where(eq(rawJobs.id, firstRun[0]?.id ?? ''));

        const renamed = boardJob('1', 'Senior Engineer');
        yield* runPipeline(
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

  test('a disabled board is not fetched', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const enabled = yield* createBoardWithJobs([]);
        const disabled = yield* createBoardWithJobs([], false);
        const fetchedUrls: string[] = [];

        yield* runPipeline(
          new Map([
            [enabled.url, [boardJob('1', 'Engineer')]],
            [disabled.url, [boardJob('1', 'Engineer')]],
          ]),
          fetchedUrls,
        );

        assert.ok(fetchedUrls.includes(enabled.url));
        assert.ok(fetchedUrls.includes('https://boards.greenhouse.io/airbnb'));
        assert.ok(!fetchedUrls.includes(disabled.url));
        assert.equal((yield* rawJobsOf(disabled.boardId)).length, 0);
      }),
    );
  });

  test('a poll counts only rows new to the board as inserted', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const board = yield* createBoardWithJobs([]);
        const pollOf = (run: BoardPipelineRun) =>
          run.polls.find((poll) => poll.boardId === board.boardId);

        const firstRun = yield* runPipeline(
          new Map([
            [board.url, [boardJob('1', 'Engineer'), boardJob('2', 'Designer')]],
          ]),
        );
        const secondRun = yield* runPipeline(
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
});
