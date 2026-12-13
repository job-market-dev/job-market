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

function ashbyRawJob(id: string): Readonly<Record<string, unknown>> {
  const job = ashbyFixtureJobs.find((candidate) => candidate['id'] === id);
  assert.ok(job !== undefined);
  return job;
}

const SOLUTIONS_CONSULTANT = 'be7b0a9e-44b0-4c0f-b947-563c83f5ca10';

function respondingWithAshbyJobs(
  jobs: readonly unknown[],
): Layer.Layer<HttpClient.HttpClient> {
  return respondingWith(
    () =>
      new Response(JSON.stringify({ apiVersion: '1', jobs }), { status: 200 }),
  );
}

function solutionsConsultantWithSalaries(
  shouldDisplayCompensationOnJobPostings: boolean,
  summaryComponents: readonly unknown[],
): Readonly<Record<string, unknown>> {
  return {
    ...ashbyRawJob(SOLUTIONS_CONSULTANT),
    shouldDisplayCompensationOnJobPostings,
    compensation: { summaryComponents },
  };
}

function salaryComponent(
  interval: string,
  currencyCode: string,
): Readonly<Record<string, unknown>> {
  return {
    compensationType: 'Salary',
    interval,
    currencyCode,
    minValue: 100000,
    maxValue: 150000,
  };
}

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
          externalId: '1515fe6d-1d8e-475b-a5ee-cefe43e78cb7',
          url: 'https://jobs.ashbyhq.com/ramp/1515fe6d-1d8e-475b-a5ee-cefe43e78cb7',
          title: 'Account Executive',
          locations: ['London, UK'],
          publishedAt: '2026-06-08T19:17:53.481Z',
          expiresAt: null,
          workplace: 'onsite',
          salary: [null, null, null, null],
          raw: ashbyRawJob('1515fe6d-1d8e-475b-a5ee-cefe43e78cb7'),
        },
        {
          externalId: '70958953-f10f-4dba-a606-80a10f80a8f6',
          url: 'https://jobs.ashbyhq.com/ramp/70958953-f10f-4dba-a606-80a10f80a8f6',
          title: 'Senior Scaled Customer Activation Manager | Canada',
          locations: ['Toronto, ON'],
          publishedAt: '2026-12-10T16:07:35.202Z',
          expiresAt: null,
          workplace: 'onsite',
          salary: [145000, 199000, 'CAD', 'year'],
          raw: ashbyRawJob('70958953-f10f-4dba-a606-80a10f80a8f6'),
        },
        {
          externalId: SOLUTIONS_CONSULTANT,
          url: `https://jobs.ashbyhq.com/ramp/${SOLUTIONS_CONSULTANT}`,
          title: 'Solutions Consultant, Post Sales | Strategic',
          locations: [
            'Remote (US)',
            'Remote (Canada)',
            'San Francisco, CA',
            'New York, NY (HQ)',
            'Toronto, ON',
            'Miami, FL',
          ],
          publishedAt: '2026-11-19T19:09:55.904Z',
          expiresAt: null,
          workplace: 'remote',
          salary: [0, 298000, 'USD', 'year'],
          raw: ashbyRawJob(SOLUTIONS_CONSULTANT),
        },
      ],
    );

    const [, activationManager] = jobs;
    assert.ok(activationManager !== undefined);
    assert.ok(activationManager.content.startsWith('# **About Ramp**'));
    assert.match(activationManager.content, / and <2 calls\n/u);
    for (const job of jobs) {
      assert.doesNotMatch(job.content, /<\/?[a-z][^>]*>/iu);
      assert.match(job.contentHash, /^[0-9a-f]{64}$/u);
    }
    assert.equal(new Set(jobs.map((job) => job.contentHash)).size, 3);
  });

  test('skips jobs that are not listed', async () => {
    const exit = await fetchJobs(
      RAMP,
      respondingWithAshbyJobs([
        { ...ashbyRawJob(SOLUTIONS_CONSULTANT), isListed: false },
      ]),
    );
    assert.ok(Exit.isSuccess(exit));
    assert.deepEqual(exit.value, []);
  });

  test('a workplace type of null leaves the workplace empty', async () => {
    const exit = await fetchJobs(
      RAMP,
      respondingWithAshbyJobs([
        { ...ashbyRawJob(SOLUTIONS_CONSULTANT), workplaceType: null },
      ]),
    );
    assert.ok(Exit.isSuccess(exit));
    assert.equal(exit.value[0]?.workplace, null);
  });

  const salaries: readonly [
    string,
    Readonly<Record<string, unknown>>,
    readonly unknown[],
  ][] = [
    [
      'takes the monthly salary the board displays',
      solutionsConsultantWithSalaries(true, [
        salaryComponent('1 MONTH', 'EUR'),
        { ...salaryComponent('1 YEAR', 'EUR'), compensationType: 'Bonus' },
      ]),
      [100000, 150000, 'EUR', 'month'],
    ],
    [
      'drops a salary the board hides',
      solutionsConsultantWithSalaries(false, [
        salaryComponent('1 YEAR', 'USD'),
      ]),
      [null, null, null, null],
    ],
    [
      'drops several salaries',
      solutionsConsultantWithSalaries(true, [
        salaryComponent('1 YEAR', 'USD'),
        salaryComponent('1 YEAR', 'CAD'),
      ]),
      [null, null, null, null],
    ],
    [
      'drops a salary with an unknown interval',
      solutionsConsultantWithSalaries(true, [salaryComponent('2 WEEK', 'USD')]),
      [null, null, null, null],
    ],
  ];

  for (const [name, job, salary] of salaries) {
    test(name, async () => {
      const exit = await fetchJobs(RAMP, respondingWithAshbyJobs([job]));
      assert.ok(Exit.isSuccess(exit));
      const [mapped] = exit.value;
      assert.deepEqual(
        [
          mapped?.salaryMin,
          mapped?.salaryMax,
          mapped?.salaryCurrency,
          mapped?.salaryPeriod,
        ],
        salary,
      );
    });
  }

  const failures: readonly [string, Board, () => Response][] = [
    ['a non-2xx status', RAMP, () => new Response('', { status: 404 })],
    [
      'a response off the schema',
      RAMP,
      () => new Response('{"jobs":[{"id":1}]}', { status: 200 }),
    ],
    [
      'a board url with a longer path',
      { provider: 'ashby', url: 'https://jobs.ashbyhq.com/ramp/jobs' },
      () => new Response(ashbyFixture, { status: 200 }),
    ],
    [
      'a board url on another host',
      { provider: 'ashby', url: 'https://ashbyhq.com/ramp' },
      () => new Response(ashbyFixture, { status: 200 }),
    ],
  ];

  for (const [name, board, respond] of failures) {
    test(`${name} fails with BoardFetchError`, async () => {
      assertBoardFetchError(await fetchJobs(board, respondingWith(respond)));
    });
  }
});
