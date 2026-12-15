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

const RAMP: Board = {
  provider: 'ashby',
  url: 'https://jobs.ashbyhq.com/ramp',
};

const ashbyFixture = await readFile(
  new URL('../fixtures/ashby-ramp-jobs.json', import.meta.url),
  'utf8',
);
const ashbyFixtureJobs =
  Schema.decodeUnknownSync(FixtureJobs)(ashbyFixture).jobs;
const [ashbyJob] = ashbyFixtureJobs;
assert.ok(ashbyJob !== undefined);

function ashbyJobs(
  jobs: readonly Readonly<Record<string, unknown>>[],
): Promise<Exit.Exit<readonly (typeof BoardRawJob.Type)[], BoardFetchError>> {
  return fetchJobs(
    RAMP,
    respondingWith(
      () => new Response(JSON.stringify({ jobs }), { status: 200 }),
    ),
  );
}

async function ashbySalary(
  job: Readonly<Record<string, unknown>>,
): Promise<unknown> {
  const exit = await ashbyJobs([job]);
  assert.ok(Exit.isSuccess(exit));
  const [mapped] = exit.value;
  assert.ok(mapped !== undefined);
  return [
    mapped.salaryMin,
    mapped.salaryMax,
    mapped.salaryCurrency,
    mapped.salaryPeriod,
  ];
}

const NO_SALARY = [null, null, null, null];

function withSummaryComponents(
  summaryComponents: readonly unknown[],
): Readonly<Record<string, unknown>> {
  return { ...ashbyJob, compensation: { summaryComponents } };
}

const SALARY_COMPONENT = {
  compensationType: 'Salary',
  interval: '1 YEAR',
  currencyCode: 'USD',
  minValue: 100000,
  maxValue: 150000,
};

describe('BoardFetcher for Ashby', () => {
  test('maps the captured Ramp response to board jobs', async () => {
    let requested: URL | undefined;
    const exit = await fetchJobs(
      RAMP,
      respondingWith((url) => {
        requested = url;
        return new Response(ashbyFixture, { status: 200 });
      }),
    );

    assert.equal(
      requested?.toString(),
      'https://api.ashbyhq.com/posting-api/job-board/ramp?includeCompensation=true',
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
          externalId: '34413f8d-26bf-4bbc-8ade-eb309a0e2245',
          url: 'https://jobs.ashbyhq.com/ramp/34413f8d-26bf-4bbc-8ade-eb309a0e2245',
          title: ' Software Engineer, Security, Cloud',
          locations: [
            'New York, NY (HQ)',
            'Remote (Canada)',
            'Remote (US)',
            'Miami, FL',
          ],
          publishedAt: '2026-04-07T17:12:35.753Z',
          expiresAt: null,
          workplace: 'hybrid',
          salary: [211400, 290600, 'USD', 'year'],
          raw: ashbyFixtureJobs[0],
        },
        {
          externalId: 'f564dcf9-9390-4a3f-896f-8047a5086040',
          url: 'https://jobs.ashbyhq.com/ramp/f564dcf9-9390-4a3f-896f-8047a5086040',
          title: 'Software Engineer, Android',
          locations: [
            'New York, NY (HQ)',
            'Remote (Canada)',
            'San Francisco, CA',
            'Remote (US)',
          ],
          publishedAt: '2025-07-31T21:58:34.674Z',
          expiresAt: null,
          workplace: 'hybrid',
          salary: [189000, 330000, 'USD', 'year'],
          raw: ashbyFixtureJobs[1],
        },
      ],
    );

    const [first] = jobs;
    assert.ok(first !== undefined);
    assert.ok(first.content.startsWith('# **About Ramp**'));
    for (const job of jobs) {
      assert.doesNotMatch(job.content, /<\/?[a-z][^>]*>/iu);
      assert.match(job.contentHash, /^[0-9a-f]{64}$/u);
    }
  });

  test('skips jobs with isListed false', async () => {
    const exit = await ashbyJobs([
      { ...ashbyJob, id: 'hidden', isListed: false },
      ashbyJob,
    ]);
    assert.ok(Exit.isSuccess(exit));
    assert.deepEqual(
      exit.value.map((job) => job.externalId),
      [ashbyJob['id']],
    );
  });

  test('keeps entities of descriptionHtml as text', async () => {
    const exit = await ashbyJobs([
      { ...ashbyJob, descriptionHtml: '<p>&lt;div&gt; R&amp;D</p>' },
    ]);
    assert.ok(Exit.isSuccess(exit));
    assert.equal(exit.value[0]?.content, '<div> R&D');
  });

  test('a job without workplaceType has no workplace', async () => {
    const exit = await ashbyJobs([{ ...ashbyJob, workplaceType: null }]);
    assert.ok(Exit.isSuccess(exit));
    assert.equal(exit.value[0]?.workplace, null);
  });

  const noSalaryCases: readonly [string, Readonly<Record<string, unknown>>][] =
    [
      [
        'a board that hides compensation',
        { ...ashbyJob, shouldDisplayCompensationOnJobPostings: false },
      ],
      ['a job without compensation', { ...ashbyJob, compensation: null }],
      [
        'a job without a Salary component',
        withSummaryComponents([
          { ...SALARY_COMPONENT, compensationType: 'EquityPercentage' },
        ]),
      ],
      [
        'a job with two Salary components',
        withSummaryComponents([SALARY_COMPONENT, SALARY_COMPONENT]),
      ],
      [
        'a Salary component with an interval off salary_period',
        withSummaryComponents([{ ...SALARY_COMPONENT, interval: '2 WEEK' }]),
      ],
    ];

  for (const [name, job] of noSalaryCases) {
    test(`${name} has no salary`, async () => {
      assert.deepEqual(await ashbySalary(job), NO_SALARY);
    });
  }

  test('a monthly Salary component maps to month', async () => {
    assert.deepEqual(
      await ashbySalary(
        withSummaryComponents([
          { ...SALARY_COMPONENT, interval: '1 MONTH', currencyCode: 'EUR' },
        ]),
      ),
      [100000, 150000, 'EUR', 'month'],
    );
  });

  const failures: readonly [string, Board, () => Response][] = [
    ['a non-2xx status', RAMP, () => new Response('', { status: 404 })],
    [
      'a response off the schema',
      RAMP,
      () => new Response('{"jobs":[{"id":1}]}', { status: 200 }),
    ],
    [
      'a board url on another host',
      { provider: 'ashby', url: 'https://example.com/ramp' },
      () => new Response(ashbyFixture, { status: 200 }),
    ],
    [
      'a board url with a longer path',
      { provider: 'ashby', url: 'https://jobs.ashbyhq.com/ramp/jobs' },
      () => new Response(ashbyFixture, { status: 200 }),
    ],
    [
      'a board url without a slug',
      { provider: 'ashby', url: 'https://jobs.ashbyhq.com' },
      () => new Response(ashbyFixture, { status: 200 }),
    ],
  ];

  for (const [name, board, respond] of failures) {
    test(`${name} fails with BoardFetchError`, async () => {
      assertBoardFetchError(await fetchJobs(board, respondingWith(respond)));
    });
  }
});
