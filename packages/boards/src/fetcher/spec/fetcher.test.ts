import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, test } from 'node:test';

import type { Board } from '@job-market/database';
import { Vacancies } from '@job-market/vacancies';
import { Effect, Layer } from 'effect';

import { ProviderVacancies } from '../../provider-vacancy/provider-vacancies.ts';
import { runInRolledBackTransaction } from '../../spec/db.test-utils.ts';
import {
  greenhouseJob,
  greenhouseResponding,
  pollBoard,
  recordingQueue,
  runFetcher,
} from '../../spec/poll.test-utils.ts';
import {
  createBoardWithVacancies,
  providerVacanciesOf,
  updateProviderVacancy,
} from '../../spec/provider-vacancy.test-utils.ts';

const fixture = await readFile(
  new URL('../../../fixtures/greenhouse-airbnb-jobs.json', import.meta.url),
  'utf8',
);

const AIRBNB: Board = {
  id: '00000000-0000-4000-8000-0000000000b0',
  provider: 'greenhouse',
  url: 'https://boards.greenhouse.io/airbnb',
  name: 'Airbnb',
  companyId: '00000000-0000-4000-8000-0000000000c0',
  enabled: true,
  intervalMinutes: 1440,
  nextRunAt: new Date('2026-12-02T10:00:00Z'),
  lastFetchedAt: null,
  lastSuccessAt: null,
  consecutiveFailures: 0,
  lastError: null,
  createdAt: new Date('2026-12-01T10:00:00Z'),
  updatedAt: new Date('2026-12-01T10:00:00Z'),
};

describe('Fetcher.run', () => {
  test('writes the vacancies of the board, closes the missing ones and queues every row still pending', async () => {
    const calls: string[] = [];
    const providerVacancies = Layer.succeed(
      ProviderVacancies,
      ProviderVacancies.of({
        upsert: (boardId, jobs) => {
          calls.push(
            `upsert ${boardId} ${jobs.map((job) => job.externalId).join()}`,
          );
          return Effect.succeed({
            inserted: 1,
            changed: 1,
            pending: [
              { id: 'new', contentHash: 'hash-new' },
              { id: 'old', contentHash: 'hash-old' },
            ],
            reopenedVacancyIds: ['returned-vacancy'],
          });
        },
        closeMissing: (boardId, externalIds) => {
          calls.push(`closeMissing ${boardId} ${externalIds.join()}`);
          return Effect.succeed({ closed: 2, vacancyIds: ['gone-vacancy'] });
        },
        load: () => Effect.die('not used'),
        link: () => Effect.die('not used'),
        markFailed: () => Effect.die('not used'),
      }),
    );
    const vacancies = Layer.succeed(
      Vacancies,
      Vacancies.of({
        loadOccupationLeaves: () => Effect.die('not used'),
        locatePlaces: () => Effect.die('not used'),
        save: () => Effect.die('not used'),
        close: (vacancyIds, reason) =>
          Effect.sync(() => {
            calls.push(`close ${vacancyIds.join()} ${reason}`);
          }),
        reopen: (vacancyIds) =>
          Effect.sync(() => {
            calls.push(`reopen ${vacancyIds.join()}`);
          }),
      }),
    );
    const { queue, sent } = recordingQueue();

    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const fetch = yield* runFetcher(
          AIRBNB,
          Layer.mergeAll(
            greenhouseResponding(fixture),
            providerVacancies,
            vacancies,
            queue,
          ),
        );

        assert.deepEqual(calls, [
          `upsert ${AIRBNB.id} 8365363,8360382,8467045`,
          `closeMissing ${AIRBNB.id} 8365363,8360382,8467045`,
          'close gone-vacancy gone',
          'reopen returned-vacancy',
        ]);
        assert.deepEqual(
          sent.map((message) => message.providerVacancyId).toSorted(),
          ['new', 'old'],
        );
        assert.deepEqual(
          sent.map((message) => message.contentHash).toSorted(),
          ['hash-new', 'hash-old'],
        );
        assert.deepEqual(fetch, {
          fetched: 3,
          inserted: 1,
          changed: 1,
          closed: 2,
          queued: 2,
        });
      }),
    );
  });

  test('С3. Без изменений — без разбора', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId } = yield* createBoardWithVacancies([]);
        yield* pollBoard(boardId, [greenhouseJob(1, 'Engineer')]);
        const [polled] = yield* providerVacanciesOf(boardId);
        assert.ok(polled !== undefined);
        yield* updateProviderVacancy(polled.id, { status: 'done' });

        const { fetch, sent } = yield* pollBoard(boardId, [
          greenhouseJob(1, 'Engineer'),
        ]);

        const [row] = yield* providerVacanciesOf(boardId);
        assert.ok(row !== undefined);
        assert.equal(row.status, 'done');
        assert.equal(row.contentHash, polled.contentHash);
        assert.deepEqual(sent, []);
        assert.deepEqual(fetch, {
          fetched: 1,
          inserted: 0,
          changed: 0,
          closed: 0,
          queued: 0,
        });
      }),
    );
  });

  test('С4. Упавшая получает второй шанс после правки', async () => {
    await runInRolledBackTransaction(
      Effect.gen(function* () {
        const { boardId } = yield* createBoardWithVacancies([]);
        yield* pollBoard(boardId, [greenhouseJob(1, 'Engineer')]);
        const [polled] = yield* providerVacanciesOf(boardId);
        assert.ok(polled !== undefined);
        yield* updateProviderVacancy(polled.id, {
          status: 'failed',
          lastError: 'model timeout',
        });

        const { fetch, sent } = yield* pollBoard(boardId, [
          greenhouseJob(1, 'Engineer', 'About Engineer, now remote'),
        ]);

        const [row] = yield* providerVacanciesOf(boardId);
        assert.ok(row !== undefined);
        assert.equal(row.status, 'pending');
        assert.equal(row.lastError, null);
        assert.notEqual(row.contentHash, polled.contentHash);
        assert.deepEqual(sent, [
          { providerVacancyId: row.id, contentHash: row.contentHash },
        ]);
        assert.deepEqual(fetch, {
          fetched: 1,
          inserted: 0,
          changed: 1,
          closed: 0,
          queued: 1,
        });
      }),
    );
  });
});
