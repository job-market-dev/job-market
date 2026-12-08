import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, test } from 'node:test';

import { Duration, Effect, Exit, Fiber, Layer, Option } from 'effect';
import { HttpClient, HttpClientResponse } from 'effect/http';
import { TestClock } from 'effect/testing';

import { TelegramPageError } from './telegram-page-error.ts';
import { TelegramPages } from './telegram-pages.ts';
import { TelegramRequestError } from './telegram-request-error.ts';

type Answer = { readonly status: number; readonly body: string } | 'never';

function fetchPage(channel: string, answer: Answer, before?: number) {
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
      const fiber = yield* TelegramPages.use((pages) =>
        pages.fetchPage(channel, before),
      ).pipe(Effect.forkChild);
      yield* TestClock.adjust(Duration.seconds(15));
      return yield* Fiber.join(fiber);
    }).pipe(
      Effect.provide(
        TelegramPages.layerWithoutDependencies.pipe(
          Layer.provide(Layer.succeed(HttpClient.HttpClient, http)),
        ),
      ),
      Effect.provide(TestClock.layer()),
    ),
  );
  return { exit, requested };
}

async function failure(
  answer: Answer,
): Promise<TelegramRequestError | TelegramPageError> {
  const exit = await fetchPage('forproducts', answer).exit;
  assert.ok(Exit.isFailure(exit));
  const error = Option.getOrUndefined(Exit.findErrorOption(exit));
  assert.ok(error !== undefined);
  return error;
}

describe('TelegramPages.fetchPage', () => {
  test('asks the preview page of the channel in lower case before the given message', async () => {
    const html = await readFile(
      path.join(import.meta.dirname, 'fixtures', 'forproducts.html'),
      'utf8',
    );

    const { exit, requested } = fetchPage(
      '@ForProducts',
      { status: 200, body: html },
      10_908,
    );
    const result = await exit;

    assert.deepEqual(requested, ['https://t.me/s/forproducts?before=10908']);
    assert.ok(Exit.isSuccess(result));
    assert.equal(result.value.messages.length, 20);
  });

  test('fails with TelegramRequestError on a status other than 2xx', async () => {
    const error = await failure({ status: 429, body: 'Too Many Requests' });

    assert.ok(error instanceof TelegramRequestError);
  });

  test('fails with TelegramRequestError when the page does not come in 15 seconds', async () => {
    const error = await failure('never');

    assert.ok(error instanceof TelegramRequestError);
  });

  test('fails with TelegramPageError when the preview is off', async () => {
    const error = await failure({
      status: 200,
      body: '<html><body>If you have Telegram, you can contact @geeksjobs right away.</body></html>',
    });

    assert.ok(error instanceof TelegramPageError);
  });
});
