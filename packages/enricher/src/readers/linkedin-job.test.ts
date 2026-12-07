import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';

import {
  ActorOutputError,
  ActorRunError,
  Apify,
  ApifyRequestError,
} from '@job-market/apify';
import type { ActorRun } from '@job-market/apify';
import { Effect, Exit, Layer, Option } from 'effect';

import { fixtureItem, loadFixture } from '../fixtures.test-utils.ts';
import type { ReadError } from '../read-error.ts';
import {
  LINKEDIN_JOB_ACTOR_ID,
  linkedinJobReader,
  parseJobUrl,
} from './linkedin-job.ts';

type RecordedRun = {
  readonly actorId: string;
  readonly input: unknown;
  readonly waitSecs: number | undefined;
};

const runs: RecordedRun[] = [];
let answer: (
  input: unknown,
) => Effect.Effect<ActorRun, ApifyRequestError | ActorRunError>;

function finishedRun(items: readonly unknown[]) {
  return Effect.succeed({ runId: 'run-1', items });
}

beforeEach(() => {
  runs.length = 0;
  answer = () => finishedRun([]);
});

const fakeApify = Layer.succeed(
  Apify,
  Apify.of({
    runActor: (actorId, input, options) => {
      runs.push({ actorId, input, waitSecs: options.waitSecs });
      return answer(input);
    },
    startActor: () => Effect.die('the reader does not start runs'),
    collectRun: () => Effect.die('the reader does not collect runs'),
  }),
);

function withId(id: number, description = 'Описание'): Record<string, unknown> {
  const item = fixtureItem('job-detail');
  const jobInfo: unknown = item['job_info'];
  assert.ok(typeof jobInfo === 'object' && jobInfo !== null);
  return { ...item, job_info: { ...jobInfo, job_posting_id: id, description } };
}

function fetchJobs(
  ids: readonly string[],
): Promise<Exit.Exit<ReadonlyMap<string, string>, ReadError>> {
  return Effect.runPromiseExit(
    linkedinJobReader.pipe(
      Effect.flatMap((reader) => reader.fetch(ids)),
      Effect.provide(fakeApify),
    ),
  );
}

async function bodies(
  ids: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const exit = await fetchJobs(ids);
  assert.ok(Exit.isSuccess(exit), String(exit));
  return exit.value;
}

async function readError(ids: readonly string[]): Promise<ReadError> {
  const exit = await fetchJobs(ids);
  assert.ok(Exit.isFailure(exit));
  return Option.getOrThrow(Exit.findErrorOption(exit));
}

describe('parseJobUrl', () => {
  const cases: [string, string | null][] = [
    ['https://www.linkedin.com/jobs/view/4479627327/', '4479627327'],
    [
      'https://www.linkedin.com/jobs/view/qa-engineering-lead-ai-at-meta-4486617493',
      '4486617493',
    ],
    [
      'https://uk.linkedin.com/jobs/view/executive-researcher-doordash-international-at-deliveroo-4486793014',
      '4486793014',
    ],
    [
      'https://www.linkedin.com/jobs/view/4489080000?original_referer=https%3A%2F%2Fwww.linkedin.com%2F',
      '4489080000',
    ],
    ['https://de.linkedin.com/jobs/view/4479627327', '4479627327'],
    ['https://www.linkedin.com/in/jane-doe', null],
    ['https://www.linkedin.com/company/acme', null],
    ['https://example.com/jobs/view/1', null],
    ['https://notlinkedin.com/jobs/view/1', null],
  ];
  for (const [url, id] of cases) {
    test(`${url} → ${String(id)}`, () => {
      assert.equal(parseJobUrl(url), id);
    });
  }
});

describe('linkedinJobReader', () => {
  test('reads jobs with one actor run and builds the section body', async () => {
    answer = () => finishedRun(loadFixture('job-detail'));

    const result = await bodies(['4478302617']);

    assert.deepEqual(runs, [
      {
        actorId: LINKEDIN_JOB_ACTOR_ID,
        input: { job_id: ['4478302617'] },
        waitSecs: 60,
      },
    ]);
    const body = result.get('4478302617');
    assert.ok(body !== undefined);
    const [heading, ...description] = body.split('\n');
    assert.equal(heading, 'Writer, Content Marketing · Stripe · New York, NY');
    const jobInfo: unknown = fixtureItem('job-detail')['job_info'];
    assert.ok(
      typeof jobInfo === 'object' &&
        jobInfo !== null &&
        'description' in jobInfo,
    );
    assert.equal(description.join('\n'), String(jobInfo.description).trim());
  });

  test('reads a closed job like any other', async () => {
    answer = () => finishedRun(loadFixture('job-detail-closed'));

    const result = await bodies(['4476845711']);

    assert.match(
      result.get('4476845711') ?? '',
      /^Video Editor · Republic Affairs · Washington, DC\n/u,
    );
  });

  test('matches items by id, not by order, and skips extra items and empty descriptions', async () => {
    answer = () =>
      finishedRun([withId(3), withId(1), withId(2, '  '), withId(99)]);

    const result = await bodies(['1', '2', '3', '4']);

    assert.deepEqual([...result.keys()].toSorted(), ['1', '3']);
  });

  test('fails with ActorOutputError for an item of unexpected shape', async () => {
    answer = () =>
      finishedRun([withId(1), { job_info: { job_posting_id: '1' } }]);

    const error = await readError(['1']);

    assert.equal(error.reader, 'linkedin-job');
    assert.ok(error.cause instanceof ActorOutputError);
    assert.match(error.cause.message, /Item 1 of run run-1/u);
  });

  test('fails with the ActorRunError of a failed run as cause', async () => {
    const failed = new ActorRunError({ runId: 'run-1', status: 'FAILED' });
    answer = () => Effect.fail(failed);

    const error = await readError(['1']);

    assert.equal(error.reader, 'linkedin-job');
    assert.equal(error.cause, failed);
  });

  test('fails with the ApifyRequestError of a refused request as cause', async () => {
    const refused = new ApifyRequestError({
      actorId: LINKEDIN_JOB_ACTOR_ID,
      statusCode: 402,
      cause: new Error('Not enough credits'),
    });
    answer = () => Effect.fail(refused);

    const error = await readError(['1']);

    assert.equal(error.cause, refused);
  });

  test('reads more than 100 ids with several actor runs of at most 100 ids', async () => {
    const ids = Array.from({ length: 150 }, (_, index) => String(index + 1));
    answer = (input) => {
      assert.ok(
        typeof input === 'object' && input !== null && 'job_id' in input,
      );
      assert.ok(Array.isArray(input.job_id));
      return finishedRun(input.job_id.map((id) => withId(Number(id))));
    };

    const result = await bodies(ids);

    assert.deepEqual(
      runs.map(({ input }) => input),
      [{ job_id: ids.slice(0, 100) }, { job_id: ids.slice(100) }],
    );
    assert.deepEqual([...result.keys()].toSorted(), ids.toSorted());
  });
});
