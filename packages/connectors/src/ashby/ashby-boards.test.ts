import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { Duration, Effect, Exit, Fiber, Layer, Option } from 'effect';
import { HttpClient, HttpClientResponse } from 'effect/http';
import { TestClock } from 'effect/testing';

import { AshbyBoards } from './ashby-boards.ts';
import type { AshbyJob } from './ashby-boards.ts';
import { AshbyRequestError } from './ashby-request-error.ts';

const fixture = readFileSync(
  new URL('fixtures/perplexity-job.json', import.meta.url),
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
      const fiber = yield* AshbyBoards.use((boards) =>
        boards.fetchJobs(board),
      ).pipe(Effect.forkChild);
      yield* TestClock.adjust(Duration.seconds(30));
      return yield* Fiber.join(fiber);
    }).pipe(
      Effect.provide(
        AshbyBoards.layerWithoutDependencies.pipe(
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
): Promise<readonly AshbyJob[]> {
  const exit = await fetchJobs(board, answer).exit;
  assert.ok(Exit.isSuccess(exit), String(exit));
  return exit.value;
}

async function failure(
  board: string,
  answer: Answer,
): Promise<AshbyRequestError> {
  const exit = await fetchJobs(board, answer).exit;
  assert.ok(Exit.isFailure(exit));
  const error = Option.getOrUndefined(Exit.findErrorOption(exit));
  assert.ok(error instanceof AshbyRequestError);
  return error;
}

describe('AshbyBoards.fetchJobs', () => {
  test('asks the board with compensation, its address encoded in the path', async () => {
    const { exit, requested } = fetchJobs('a b/c', {
      status: 200,
      body: '{"jobs":[]}',
    });
    await exit;

    assert.deepEqual(requested, [
      'https://api.ashbyhq.com/posting-api/job-board/a%20b%2Fc?includeCompensation=true',
    ]);
  });

  test('maps a real Perplexity job', async () => {
    const [job] = await jobs('perplexity', {
      status: 200,
      body: `{"jobs":[${fixture}]}`,
    });

    assert.equal(job?.id, 'd5bc2302-202f-4596-9c4d-8720d1e79064');
    assert.equal(job.listed, true);
    assert.deepEqual(job.secondaryLocations, ['New York City']);
    assert.equal(job.compensation, '$190K – $250K • Offers Equity');
  });

  test('a salary the company does not show is left out', async () => {
    const hidden = JSON.stringify({
      ...JSON.parse(fixture),
      shouldDisplayCompensationOnJobPostings: false,
    });

    const [job] = await jobs('perplexity', {
      status: 200,
      body: `{"jobs":[${hidden}]}`,
    });

    assert.equal(job?.compensation, null);
  });

  test('fails with AshbyRequestError on a status other than 2xx', async () => {
    const error = await failure('acme', { status: 404, body: 'Not Found' });

    assert.equal(error.board, 'acme');
  });

  test('fails with AshbyRequestError on a page instead of jobs', async () => {
    await failure('stub', {
      status: 200,
      body: '<html><body>Board is closed</body></html>',
    });
  });

  test('fails with AshbyRequestError when the board does not answer in 30 seconds', async () => {
    await failure('slow', 'never');
  });
});
