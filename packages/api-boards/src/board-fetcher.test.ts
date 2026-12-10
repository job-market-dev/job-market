import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, test } from 'node:test';

import { Effect, Exit, Fiber, Layer, Option, Schema } from 'effect';
import { HttpClient, HttpClientError, HttpClientResponse } from 'effect/http';
import { TestClock } from 'effect/testing';

import { BoardFetcher } from './board-fetcher.ts';
import { BoardFetchError } from './board-job.ts';
import type { Board, BoardJob } from './board-job.ts';

const AIRBNB: Board = {
  provider: 'greenhouse',
  url: 'https://boards.greenhouse.io/airbnb',
};

const fixture = await readFile(
  new URL('../fixtures/greenhouse-airbnb-jobs.json', import.meta.url),
  'utf8',
);

const FixtureJobs = Schema.fromJsonString(
  Schema.Struct({
    jobs: Schema.Array(Schema.Record(Schema.String, Schema.Unknown)),
  }),
);
const fixtureJobs = Schema.decodeUnknownSync(FixtureJobs)(fixture).jobs;

function rawJob(id: string): unknown {
  return fixtureJobs.find((job) => String(job['id']) === id);
}

function respondingWith(
  respond: (url: URL) => Response,
): Layer.Layer<HttpClient.HttpClient> {
  return Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request, url) =>
      Effect.succeed(HttpClientResponse.fromWeb(request, respond(url))),
    ),
  );
}

function fetchJobs(
  board: Board,
  client: Layer.Layer<HttpClient.HttpClient>,
): Promise<Exit.Exit<readonly BoardJob[], BoardFetchError>> {
  return Effect.runPromiseExit(
    BoardFetcher.use((fetcher) => fetcher.fetchJobs(board)).pipe(
      Effect.provide(
        BoardFetcher.layerWithoutDependencies.pipe(Layer.provide(client)),
      ),
    ),
  );
}

function assertBoardFetchError(exit: Exit.Exit<unknown, unknown>): void {
  assert.ok(
    Option.getOrUndefined(Exit.findErrorOption(exit)) instanceof
      BoardFetchError,
  );
}

describe('BoardFetcher for Greenhouse', () => {
  test('maps the captured Airbnb response to board jobs', async () => {
    let requested: URL | undefined;
    const exit = await fetchJobs(
      AIRBNB,
      respondingWith((url) => {
        requested = url;
        return new Response(fixture, { status: 200 });
      }),
    );

    assert.equal(
      requested?.toString(),
      'https://boards-api.greenhouse.io/v1/boards/airbnb/jobs?content=true',
    );
    assert.ok(Exit.isSuccess(exit));
    const jobs = exit.value;

    assert.deepEqual(
      jobs.map((job) => ({
        externalId: job.externalId,
        url: job.url,
        title: job.title,
        locations: job.locations,
        publishedAt: job.publishedAt.toISOString(),
        expiresAt: job.expiresAt?.toISOString() ?? null,
        closed: job.closed,
        workplace: job.workplace,
        salary: job.salary,
        raw: job.raw,
      })),
      [
        {
          externalId: '8365363',
          url: 'https://careers.airbnb.com/positions/8365363?gh_jid=8365363',
          title: 'Account Executive (Hotels)',
          locations: ['Barcelona, Spain'],
          publishedAt: '2026-11-10T09:49:33.000Z',
          expiresAt: null,
          closed: false,
          workplace: null,
          salary: null,
          raw: rawJob('8365363'),
        },
        {
          externalId: '8360382',
          url: 'https://careers.airbnb.com/positions/8360382?gh_jid=8360382',
          title: 'Legal Intern, Tax',
          locations: ['United States'],
          publishedAt: '2026-12-01T07:45:00.000Z',
          expiresAt: '2027-01-05T07:45:00.000Z',
          closed: false,
          workplace: null,
          salary: null,
          raw: rawJob('8360382'),
        },
        {
          externalId: '8467045',
          url: 'https://careers.airbnb.com/positions/8467045?gh_jid=8467045',
          title: 'Law Enforcement Engagement Regional Lead, APAC',
          locations: ['Singapore, Singapore', 'Sydney, Australia'],
          publishedAt: '2026-12-09T06:47:53.000Z',
          expiresAt: null,
          closed: false,
          workplace: null,
          salary: null,
          raw: rawJob('8467045'),
        },
      ],
    );

    const [first] = jobs;
    assert.ok(first !== undefined);
    assert.ok(
      first.content.startsWith(
        'Airbnb was born in 2007 when two hosts welcomed three guests',
      ),
    );
    assert.match(first.content, /\*\*The Community You Will Join:\*\*/u);
    for (const job of jobs) {
      assert.doesNotMatch(job.content, /<\/?[a-z][^>]*>/iu);
      assert.doesNotMatch(job.content, /&(?:[a-z]+|#\d+);/iu);
      assert.match(job.contentHash, /^[0-9a-f]{64}$/u);
    }
    assert.equal(new Set(jobs.map((job) => job.contentHash)).size, 3);
  });

  const failures: readonly [string, Board, () => Response][] = [
    ['a non-2xx status', AIRBNB, () => new Response('', { status: 503 })],
    [
      'a redirect',
      AIRBNB,
      () =>
        new Response('', {
          status: 302,
          headers: { location: 'https://www.greenhouse.com' },
        }),
    ],
    [
      'a response off the schema',
      AIRBNB,
      () => new Response('{"jobs":[{"id":"x"}]}', { status: 200 }),
    ],
    [
      'a response that is not JSON',
      AIRBNB,
      () => new Response('<html></html>', { status: 200 }),
    ],
    [
      'a board url without a token',
      { provider: 'greenhouse', url: 'https://boards.greenhouse.io' },
      () => new Response(fixture, { status: 200 }),
    ],
    [
      'a board url on another host',
      { provider: 'greenhouse', url: 'https://example.com/airbnb' },
      () => new Response(fixture, { status: 200 }),
    ],
  ];

  for (const [name, board, respond] of failures) {
    test(`${name} fails with BoardFetchError`, async () => {
      assertBoardFetchError(await fetchJobs(board, respondingWith(respond)));
    });
  }

  test('a network failure fails with BoardFetchError', async () => {
    const offline = Layer.succeed(
      HttpClient.HttpClient,
      HttpClient.make((request) =>
        Effect.fail(
          new HttpClientError.HttpClientError({
            reason: new HttpClientError.TransportError({
              request,
              description: 'connection refused',
            }),
          }),
        ),
      ),
    );
    assertBoardFetchError(await fetchJobs(AIRBNB, offline));
  });

  test('a response slower than 30 seconds fails with BoardFetchError', async () => {
    const hanging = Layer.succeed(
      HttpClient.HttpClient,
      HttpClient.make(() => Effect.never),
    );
    const exit = await Effect.runPromiseExit(
      Effect.gen(function* () {
        const fetching = yield* BoardFetcher.use((fetcher) =>
          fetcher.fetchJobs(AIRBNB),
        ).pipe(Effect.forkChild);
        yield* TestClock.adjust('30 seconds');
        return yield* Fiber.join(fetching);
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            BoardFetcher.layerWithoutDependencies.pipe(Layer.provide(hanging)),
            TestClock.layer(),
          ),
        ),
      ),
    );
    assertBoardFetchError(exit);
  });
});
