import assert from 'node:assert/strict';

import { Db, boards } from '@job-market/database';
import type { Board } from '@job-market/database';
import { Vacancies } from '@job-market/vacancies';
import { eq } from 'drizzle-orm';
import { Effect, Layer } from 'effect';
import { HttpClient, HttpClientResponse } from 'effect/http';

import { Fetcher } from '../fetcher/fetcher.ts';
import type { ModelVacancyFields } from '../parser/internal/prompt.ts';
import { Queue } from '../parser/queue.ts';
import { ProviderVacancies } from '../provider-vacancy/provider-vacancies.ts';

export const testVacancies = Vacancies.Vacancies.layerWithoutDependencies.pipe(
  Layer.provide(
    Vacancies.CurrencyRates.layerWithoutDependencies.pipe(
      Layer.provide(
        Layer.succeed(
          Vacancies.CurrencyRateFetcher,
          Vacancies.CurrencyRateFetcher.of({
            fetchUsdRates: () => Effect.die('Тесты не загружают курсы'),
          }),
        ),
      ),
    ),
  ),
);

type GreenhouseJobJson = {
  readonly id: number;
  readonly absolute_url: string;
  readonly title: string;
  readonly content: string;
  readonly first_published: string;
  readonly application_deadline: null;
  readonly offices: readonly { readonly name: string }[];
};

type SentMessage = {
  readonly providerVacancyId: string;
  readonly contentHash: string;
};

export function greenhouseJob(
  id: number,
  title: string,
  content = `About ${title}`,
): GreenhouseJobJson {
  return {
    id,
    absolute_url: `https://careers.example.com/${id}`,
    title,
    content,
    first_published: '2026-12-01T10:00:00Z',
    application_deadline: null,
    offices: [{ name: 'Berlin, Germany' }],
  };
}

export function greenhouseResponding(body: string, status = 200) {
  return Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) =>
      Effect.succeed(
        HttpClientResponse.fromWeb(
          request,
          new Response(body, {
            status,
            headers: { 'content-type': 'application/json' },
          }),
        ),
      ),
    ),
  );
}

export function recordingQueue() {
  const sent: SentMessage[] = [];
  const queue = Layer.succeed(
    Queue,
    Queue.of({
      send: (providerVacancyId, contentHash) =>
        Effect.sync(() => {
          sent.push({ providerVacancyId, contentHash });
        }),
    }),
  );
  return { queue, sent };
}

export function runFetcher<R>(
  board: Board,
  dependencies: Layer.Layer<
    HttpClient.HttpClient | ProviderVacancies | Vacancies.Vacancies | Queue,
    never,
    R
  >,
) {
  return Fetcher.use((fetcher) => fetcher.run(board)).pipe(
    Effect.provide(
      Fetcher.layerWithoutDependencies.pipe(Layer.provide(dependencies)),
    ),
  );
}

export function pollBoard(boardId: string, jobs: readonly GreenhouseJobJson[]) {
  return pollBoardResponding(
    boardId,
    greenhouseResponding(JSON.stringify({ jobs })),
  );
}

export const pollBoardResponding = Effect.fn('pollBoardResponding')(function* (
  boardId: string,
  provider: Layer.Layer<HttpClient.HttpClient>,
) {
  const db = yield* Db;
  const [board] = yield* db.select().from(boards).where(eq(boards.id, boardId));
  assert.ok(board !== undefined);
  const { queue, sent } = recordingQueue();
  const fetch = yield* runFetcher(
    board,
    Layer.mergeAll(
      provider,
      ProviderVacancies.layerWithoutDependencies,
      testVacancies,
      queue,
    ),
  );
  return { fetch, sent };
});

export const pollingDuringExtract = Effect.fn('pollingDuringExtract')(
  function* (
    boardId: string,
    jobs: readonly GreenhouseJobJson[],
    answer: typeof ModelVacancyFields.Type,
  ) {
    const db = yield* Db;
    return () =>
      pollBoard(boardId, jobs).pipe(
        Effect.as(answer),
        Effect.provideService(Db, db),
        Effect.orDie,
      );
  },
);
