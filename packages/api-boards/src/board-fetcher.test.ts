import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, test } from 'node:test';

import { Effect, Exit, Fiber, Layer, Option, Schema } from 'effect';
import { HttpClient, HttpClientError, HttpClientResponse } from 'effect/http';
import { TestClock } from 'effect/testing';

import { BoardFetcher } from './board-fetcher.ts';
import { BoardFetchError } from './board-job.ts';
import type { Board, BoardRawJob } from './board-job.ts';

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
): Promise<Exit.Exit<readonly (typeof BoardRawJob.Type)[], BoardFetchError>> {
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
        workplace: job.workplace,
        salaryMin: job.salaryMin,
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
          workplace: null,
          salaryMin: null,
          raw: rawJob('8365363'),
        },
        {
          externalId: '8360382',
          url: 'https://careers.airbnb.com/positions/8360382?gh_jid=8360382',
          title: 'Legal Intern, Tax',
          locations: ['United States'],
          publishedAt: '2026-12-01T07:45:00.000Z',
          expiresAt: '2027-01-05T07:45:00.000Z',
          workplace: null,
          salaryMin: null,
          raw: rawJob('8360382'),
        },
        {
          externalId: '8467045',
          url: 'https://careers.airbnb.com/positions/8467045?gh_jid=8467045',
          title: 'Law Enforcement Engagement Regional Lead, APAC',
          locations: ['Singapore, Singapore', 'Sydney, Australia'],
          publishedAt: '2026-12-09T06:47:53.000Z',
          expiresAt: null,
          workplace: null,
          salaryMin: null,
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

const PERPLEXITY: Board = {
  provider: 'ashby',
  url: 'https://jobs.ashbyhq.com/perplexity',
};

const ashbyFixture = await readFile(
  new URL('../fixtures/ashby-perplexity-jobs.json', import.meta.url),
  'utf8',
);
const ashbyFixtureJobs =
  Schema.decodeUnknownSync(FixtureJobs)(ashbyFixture).jobs;

const LISTED_WITH_SALARY_ID = 'd5bc2302-202f-4596-9c4d-8720d1e79064';

function ashbyRawJob(id: string): Readonly<Record<string, unknown>> {
  const job = ashbyFixtureJobs.find((candidate) => candidate['id'] === id);
  assert.ok(job !== undefined);
  return job;
}

function compensationOf(
  ...summaryComponents: readonly {
    compensationType: string;
    interval: string;
  }[]
): Readonly<Record<string, unknown>> {
  return {
    summaryComponents: summaryComponents.map(
      ({ compensationType, interval }) => ({
        compensationType,
        interval,
        currencyCode: 'USD',
        minValue: 100000,
        maxValue: 150000,
      }),
    ),
  };
}

function respondingWithAshbyJobs(
  jobs: readonly Readonly<Record<string, unknown>>[],
): Layer.Layer<HttpClient.HttpClient> {
  return respondingWith(
    () =>
      new Response(JSON.stringify({ jobs, apiVersion: '1' }), { status: 200 }),
  );
}

describe('BoardFetcher for Ashby', () => {
  test('maps the captured Perplexity response to board jobs', async () => {
    let requested: URL | undefined;
    const exit = await fetchJobs(
      PERPLEXITY,
      respondingWith((url) => {
        requested = url;
        return new Response(ashbyFixture, { status: 200 });
      }),
    );

    assert.equal(
      requested?.toString(),
      'https://api.ashbyhq.com/posting-api/job-board/perplexity?includeCompensation=true',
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
        expiresAt: job.expiresAt,
        workplace: job.workplace,
        salary: [
          job.salaryMin,
          job.salaryMax,
          job.salaryCurrency,
          job.salaryPeriod,
        ],
        raw: job.raw,
      })),
      [
        {
          externalId: LISTED_WITH_SALARY_ID,
          url: 'https://jobs.ashbyhq.com/Perplexity/d5bc2302-202f-4596-9c4d-8720d1e79064',
          title: 'Product Marketing Manager, Partnerships',
          locations: ['San Francisco', 'New York City'],
          publishedAt: '2026-07-30T21:04:56.462Z',
          expiresAt: null,
          workplace: 'hybrid',
          salary: [190000, 250000, 'USD', 'year'],
          raw: ashbyRawJob(LISTED_WITH_SALARY_ID),
        },
        {
          externalId: 'dd80ab52-34bd-42af-aa5e-6283b7e6c194',
          url: 'https://jobs.ashbyhq.com/Perplexity/dd80ab52-34bd-42af-aa5e-6283b7e6c194',
          title:
            'Member of Technical Staff (Backend/Infrastructure Engineer, Search)',
          locations: ['Belgrade', 'London', 'Dublin'],
          publishedAt: '2025-03-07T18:29:05.894Z',
          expiresAt: null,
          workplace: null,
          salary: [null, null, null, null],
          raw: ashbyRawJob('dd80ab52-34bd-42af-aa5e-6283b7e6c194'),
        },
        {
          externalId: 'b36dddf5-83e6-465a-8009-01c32e284c44',
          url: 'https://jobs.ashbyhq.com/Perplexity/b36dddf5-83e6-465a-8009-01c32e284c44',
          title: 'Member of Technical Staff (Software Engineer, Privacy)',
          locations: [
            'Remote (United States)',
            'San Francisco',
            'New York City',
          ],
          publishedAt: '2026-12-03T17:29:32.382Z',
          expiresAt: null,
          workplace: 'remote',
          salary: [220000, 405000, 'USD', 'year'],
          raw: ashbyRawJob('b36dddf5-83e6-465a-8009-01c32e284c44'),
        },
        {
          externalId: 'd680e788-14d3-43f6-8ce8-5df486ca32d0',
          url: 'https://jobs.ashbyhq.com/Perplexity/d680e788-14d3-43f6-8ce8-5df486ca32d0',
          title: 'Member of Data Staff (Data Scientist)',
          locations: ['San Francisco'],
          publishedAt: '2026-02-20T22:15:24.417Z',
          expiresAt: null,
          workplace: 'onsite',
          salary: [175000, 330000, 'USD', 'year'],
          raw: ashbyRawJob('d680e788-14d3-43f6-8ce8-5df486ca32d0'),
        },
      ],
    );

    const [first] = jobs;
    assert.ok(first !== undefined);
    assert.ok(
      first.content.startsWith(
        'Perplexity is revolutionizing how the world gets work done',
      ),
    );
    assert.match(first.content, /This is a 0>1 role/u);
    assert.match(first.content, /^## Responsibilities$/mu);
    for (const job of jobs) {
      assert.doesNotMatch(job.content, /<\/?[a-z][^>]*>/iu);
      assert.match(job.contentHash, /^[0-9a-f]{64}$/u);
    }
    assert.equal(new Set(jobs.map((job) => job.contentHash)).size, 4);
  });

  test('skips jobs that are not listed', async () => {
    const exit = await fetchJobs(
      PERPLEXITY,
      respondingWithAshbyJobs([
        { ...ashbyRawJob(LISTED_WITH_SALARY_ID), isListed: false },
      ]),
    );
    assert.ok(Exit.isSuccess(exit));
    assert.deepEqual(exit.value, []);
  });

  const salaryCases: readonly [string, Readonly<Record<string, unknown>>][] = [
    [
      'the board hides compensation',
      {
        shouldDisplayCompensationOnJobPostings: false,
        compensation: compensationOf({
          compensationType: 'Salary',
          interval: '1 YEAR',
        }),
      },
    ],
    [
      'there is no Salary component',
      {
        compensation: compensationOf({
          compensationType: 'Commission',
          interval: '1 YEAR',
        }),
      },
    ],
    [
      'there are several Salary components',
      {
        compensation: compensationOf(
          { compensationType: 'Salary', interval: '1 YEAR' },
          { compensationType: 'Salary', interval: '1 HOUR' },
        ),
      },
    ],
    [
      'the interval has no salary period',
      {
        compensation: compensationOf({
          compensationType: 'Salary',
          interval: '6 MONTH',
        }),
      },
    ],
  ];

  for (const [name, overrides] of salaryCases) {
    test(`salary fields are null when ${name}`, async () => {
      const exit = await fetchJobs(
        PERPLEXITY,
        respondingWithAshbyJobs([
          { ...ashbyRawJob(LISTED_WITH_SALARY_ID), ...overrides },
        ]),
      );
      assert.ok(Exit.isSuccess(exit));
      assert.deepEqual(
        exit.value.map((job) => [
          job.salaryMin,
          job.salaryMax,
          job.salaryCurrency,
          job.salaryPeriod,
        ]),
        [[null, null, null, null]],
      );
    });
  }

  const failures: readonly [string, Board, () => Response][] = [
    ['a non-2xx status', PERPLEXITY, () => new Response('', { status: 404 })],
    [
      'a redirect',
      PERPLEXITY,
      () =>
        new Response('', {
          status: 302,
          headers: { location: 'https://www.ashbyhq.com' },
        }),
    ],
    [
      'a response off the schema',
      PERPLEXITY,
      () => new Response('{"jobs":[{"id":1}]}', { status: 200 }),
    ],
    [
      'a board url with a job path',
      {
        provider: 'ashby',
        url: 'https://jobs.ashbyhq.com/perplexity/d5bc2302-202f-4596-9c4d-8720d1e79064',
      },
      () => new Response(ashbyFixture, { status: 200 }),
    ],
    [
      'a board url on another host',
      { provider: 'ashby', url: 'https://example.com/perplexity' },
      () => new Response(ashbyFixture, { status: 200 }),
    ],
  ];

  for (const [name, board, respond] of failures) {
    test(`${name} fails with BoardFetchError`, async () => {
      assertBoardFetchError(await fetchJobs(board, respondingWith(respond)));
    });
  }
});
