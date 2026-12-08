import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { AnthropicClient } from '@effect/ai-anthropic';
import { Duration, Effect, Exit, Fiber, Layer } from 'effect';
import { HttpClient, HttpClientResponse } from 'effect/http';
import { TestClock } from 'effect/testing';

import { Extractor, ExtractorModelLive } from './extractor.ts';
import { modelVacancy, publication, TREE } from './fixtures.test-utils.ts';
import { OccupationTree } from './occupation-tree.ts';

function fakeGateway(answer: unknown) {
  const requests: unknown[] = [];
  const http = HttpClient.make((request) => {
    const bytes: unknown = Reflect.get(request.body, 'body');
    assert.ok(bytes instanceof Uint8Array);
    requests.push(JSON.parse(new TextDecoder().decode(bytes)));
    return Effect.succeed(
      HttpClientResponse.fromWeb(
        request,
        Response.json({
          id: 'msg_1',
          type: 'message',
          role: 'assistant',
          model: 'anthropic/claude-haiku-5.5',
          content: [{ type: 'text', text: JSON.stringify(answer) }],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 100, output_tokens: 20 },
        }),
      ),
    );
  });
  const layer = Extractor.layerWithoutDependencies.pipe(
    Layer.provide(ExtractorModelLive),
    Layer.provide(
      Layer.succeed(
        OccupationTree,
        OccupationTree.of({ load: Effect.succeed(TREE) }),
      ),
    ),
    Layer.provide(AnthropicClient.layer({ apiUrl: 'https://gateway.test' })),
    Layer.provide(Layer.succeed(HttpClient.HttpClient, http)),
  );
  return { layer, requests };
}

describe('ExtractorModelLive', () => {
  test('asks the gateway for the answer schema of the tree with thinking disabled', async () => {
    const gateway = fakeGateway({ vacancies: [modelVacancy()] });

    const result = await Effect.runPromise(
      Extractor.use((extractor) => extractor.extract(publication)).pipe(
        Effect.provide(gateway.layer),
      ),
    );

    assert.deepEqual(
      result.map((role) => role.occupationId),
      ['frontend'],
    );
    const [body] = gateway.requests;
    assert.ok(typeof body === 'object' && body !== null);
    assert.deepEqual(Reflect.get(body, 'thinking'), { type: 'disabled' });
    assert.equal(Reflect.get(body, 'model'), 'anthropic/claude-haiku-5.5');
    assert.equal(Reflect.get(body, 'max_tokens'), 16_384);
    const format = JSON.stringify(Reflect.get(body, 'output_config'));
    assert.match(format, /\["root","it","engineering","frontend"\]/u);
  });

  test('checks left out of the request schema still reject an answer without roles', async () => {
    const gateway = fakeGateway({ vacancies: [] });

    const exit = await Effect.runPromiseExit(
      Effect.gen(function* () {
        const fiber = yield* Extractor.use((extractor) =>
          extractor.extract(publication),
        ).pipe(Effect.forkChild);
        yield* TestClock.adjust(Duration.seconds(10));
        return yield* Fiber.join(fiber);
      }).pipe(Effect.provide(gateway.layer), Effect.provide(TestClock.layer())),
    );

    assert.ok(Exit.isFailure(exit), String(exit));
    assert.equal(gateway.requests.length, 3);
    const [body] = gateway.requests;
    assert.ok(typeof body === 'object' && body !== null);
    const format = JSON.stringify(Reflect.get(body, 'output_config'));
    assert.doesNotMatch(format, /minItems/u);
  });
});
