import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, test } from 'node:test';

import type { Board } from '@job-market/database';
import { Effect, Layer } from 'effect';
import { HttpClient, HttpClientResponse } from 'effect/http';

import { ProviderVacancyQueue } from '../parser/provider-vacancy-queue.ts';
import { ProviderVacancies } from '../provider-vacancy/provider-vacancies.ts';
import { BoardFetcher } from './board-fetcher.ts';

const fixture = await readFile(
  new URL('../../fixtures/greenhouse-airbnb-jobs.json', import.meta.url),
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

const greenhouse = Layer.succeed(
  HttpClient.HttpClient,
  HttpClient.make((request) =>
    Effect.succeed(
      HttpClientResponse.fromWeb(
        request,
        new Response(fixture, {
          headers: { 'content-type': 'application/json' },
        }),
      ),
    ),
  ),
);

describe('BoardFetcher.run', () => {
  test('writes the vacancies of the board and queues every row still pending', async () => {
    const upserted: { boardId: string; externalIds: string[] }[] = [];
    const sent: string[] = [];
    const providerVacancies = Layer.succeed(
      ProviderVacancies,
      ProviderVacancies.of({
        upsert: (boardId, jobs) => {
          upserted.push({
            boardId,
            externalIds: jobs.map((job) => job.externalId),
          });
          return Effect.succeed({ inserted: 1, pendingIds: ['new', 'old'] });
        },
        load: () => Effect.die('not used'),
        link: () => Effect.die('not used'),
        markFailed: () => Effect.die('not used'),
      }),
    );
    const queue = Layer.succeed(
      ProviderVacancyQueue,
      ProviderVacancyQueue.of({
        send: (providerVacancyId) =>
          Effect.sync(() => {
            sent.push(providerVacancyId);
          }),
      }),
    );

    const fetch = await Effect.runPromise(
      BoardFetcher.use((fetcher) => fetcher.run(AIRBNB)).pipe(
        Effect.provide(
          BoardFetcher.layerWithoutDependencies.pipe(
            Layer.provide([greenhouse, providerVacancies, queue]),
          ),
        ),
      ),
    );

    assert.deepEqual(upserted, [
      { boardId: AIRBNB.id, externalIds: ['8365363', '8360382', '8467045'] },
    ]);
    assert.deepEqual(sent.toSorted(), ['new', 'old']);
    assert.deepEqual(fetch, { fetched: 3, inserted: 1, queued: 2 });
  });
});
