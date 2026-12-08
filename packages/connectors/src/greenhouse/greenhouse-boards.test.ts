import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { Duration, Effect, Exit, Fiber, Layer, Option } from 'effect';
import { HttpClient, HttpClientResponse } from 'effect/http';
import { TestClock } from 'effect/testing';

import { GreenhouseBoards } from './greenhouse-boards.ts';
import type { GreenhouseJob } from './greenhouse-boards.ts';
import { GreenhouseRequestError } from './greenhouse-request-error.ts';
import { jobContent } from './job-content.ts';

const fixture = readFileSync(
  new URL('fixtures/wrike-job.json', import.meta.url),
  'utf8',
);

type Answer = { readonly status: number; readonly body: string } | 'never';

function fetchJobs(board: string, answer: Answer) {
  const requested: string[] = [];
  const http = HttpClient.make((request, url) => {
    requested.push(url.href);
    if (answer === 'never') return Effect.never;
    return Effect.succeed(
      HttpClientResponse.fromWeb(
        request,
        new Response(answer.body, { status: answer.status }),
      ),
    );
  });
  const exit = Effect.runPromiseExit(
    Effect.gen(function* () {
      const fiber = yield* GreenhouseBoards.use((boards) =>
        boards.fetchJobs(board),
      ).pipe(Effect.forkChild);
      yield* TestClock.adjust(Duration.seconds(30));
      return yield* Fiber.join(fiber);
    }).pipe(
      Effect.provide(
        GreenhouseBoards.layerWithoutDependencies.pipe(
          Layer.provide(Layer.succeed(HttpClient.HttpClient, http)),
        ),
      ),
      Effect.provide(TestClock.layer()),
    ),
  );
  return { exit, requested };
}

async function jobs(
  board: string,
  answer: Answer,
): Promise<readonly GreenhouseJob[]> {
  const exit = await fetchJobs(board, answer).exit;
  assert.ok(Exit.isSuccess(exit), String(exit));
  return exit.value;
}

async function failure(
  board: string,
  answer: Answer,
): Promise<GreenhouseRequestError> {
  const exit = await fetchJobs(board, answer).exit;
  assert.ok(Exit.isFailure(exit));
  const error = Option.getOrUndefined(Exit.findErrorOption(exit));
  assert.ok(error instanceof GreenhouseRequestError);
  return error;
}

describe('GreenhouseBoards.fetchJobs', () => {
  test('asks the board with job texts, its token encoded in the path', async () => {
    const { exit, requested } = fetchJobs('a b/c', {
      status: 200,
      body: '{"jobs":[]}',
    });
    await exit;

    assert.deepEqual(requested, [
      'https://boards-api.greenhouse.io/v1/boards/a%20b%2Fc/jobs?content=true',
    ]);
  });

  test('maps a real Wrike job and turns it into the text of a publication', async () => {
    const [job] = await jobs('wrike', {
      status: 200,
      body: `{"jobs":[${fixture}],"meta":{"total":1}}`,
    });

    assert.ok(job !== undefined);
    assert.equal(job.id, 4_664_056_005);
    assert.equal(job.companyName, 'Wrike');
    assert.equal(job.firstPublished, '2026-02-19T05:41:46-05:00');
    const lines = jobContent(job).split('\n');
    assert.deepEqual(lines.slice(0, 4), [
      '# Account Development Manager 1 -Evening shift (15:30 - 00:00)',
      'Локация: Prague',
      'Отделы: 3210 Expand EMEA',
      '',
    ]);
    assert.ok(lines.includes('## About the Role:'));
    assert.ok(!lines.some((line) => /[<>]|&#39;|&nbsp;/u.test(line)));
  });

  test('keeps a job without optional fields and trims empty names away', async () => {
    const [job] = await jobs('wrike', {
      status: 200,
      body: JSON.stringify({
        jobs: [
          {
            id: 1,
            title: 'Designer',
            absolute_url: 'https://job-boards.greenhouse.io/wrike/jobs/1',
            updated_at: '2026-11-04T07:16:11Z',
            company_name: '  ',
            location: null,
            departments: [{ name: ' Design ' }, { name: '' }],
          },
        ],
      }),
    });

    assert.deepEqual(job, {
      id: 1,
      title: 'Designer',
      absoluteUrl: 'https://job-boards.greenhouse.io/wrike/jobs/1',
      content: '',
      updatedAt: '2026-11-04T07:16:11Z',
      firstPublished: null,
      companyName: null,
      location: null,
      departments: ['Design'],
      offices: [],
      requisitionId: null,
      language: null,
    });
  });

  test('fails with GreenhouseRequestError on a status other than 2xx', async () => {
    const error = await failure('acme', {
      status: 404,
      body: '{"status":404}',
    });

    assert.equal(error.board, 'acme');
  });

  test('fails with GreenhouseRequestError on a page instead of jobs', async () => {
    await failure('stub', {
      status: 200,
      body: '<html><body>Board is closed</body></html>',
    });
  });

  test('fails with GreenhouseRequestError when the board does not answer in 30 seconds', async () => {
    await failure('slow', 'never');
  });
});
