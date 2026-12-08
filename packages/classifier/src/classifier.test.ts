import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { AnthropicClient } from '@effect/ai-anthropic';
import type { PublicationForModel } from '@job-market/publication-text';
import { Duration, Effect, Exit, Fiber, Layer, Option, Stream } from 'effect';
import { AiError, LanguageModel } from 'effect/ai';
import type { Response as AiResponse } from 'effect/ai';
import { HttpClient, HttpClientResponse } from 'effect/http';
import { TestClock } from 'effect/testing';

import { ClassificationError } from './classification-error.ts';
import { Classifier, ClassifierModelLive } from './classifier.ts';

function publication(
  overrides: Partial<PublicationForModel> = {},
): PublicationForModel {
  return {
    connector: 'open-telegram',
    content: 'Ищем Senior Frontend (React) в команду платежей, remote из ЕС',
    postedAt: new Date('2026-11-20T10:00:00.000Z'),
    author: {
      name: 'Job for Products and Projects',
      url: 'https://t.me/forproducts',
      headline: null,
    },
    ...overrides,
  };
}

type FakeModel = {
  readonly layer: Layer.Layer<LanguageModel.LanguageModel>;
  readonly calls: LanguageModel.ProviderOptions[];
};

function fakeModel(
  answer: (
    options: LanguageModel.ProviderOptions,
  ) => Effect.Effect<AiResponse.PartEncoded[], AiError.AiError>,
): FakeModel {
  const calls: LanguageModel.ProviderOptions[] = [];
  const layer = Layer.effect(
    LanguageModel.LanguageModel,
    LanguageModel.make({
      generateText: (options) => {
        calls.push(options);
        return answer(options);
      },
      streamText: () => Stream.empty,
    }),
  );
  return { layer, calls };
}

function answering(output: unknown): FakeModel {
  return fakeModel(() =>
    Effect.succeed([{ type: 'text', text: JSON.stringify(output) }]),
  );
}

function run<A, E>(model: FakeModel, program: Effect.Effect<A, E, Classifier>) {
  return Effect.runPromiseExit(
    program.pipe(
      Effect.provide(
        Classifier.layerWithoutDependencies.pipe(Layer.provide(model.layer)),
      ),
      Effect.provide(TestClock.layer()),
    ),
  );
}

function forkClassify(input: PublicationForModel) {
  return Classifier.use((classifier) => classifier.classify(input)).pipe(
    Effect.forkChild,
  );
}

function classify(
  input: PublicationForModel,
  model: FakeModel,
  elapsed: Duration.Input = Duration.zero,
) {
  return run(
    model,
    Effect.gen(function* () {
      const fiber = yield* forkClassify(input);
      yield* TestClock.adjust(elapsed);
      return yield* Fiber.join(fiber);
    }),
  );
}

function failure(
  exit: Exit.Exit<unknown, ClassificationError>,
): ClassificationError {
  assert.ok(Exit.isFailure(exit));
  return Option.getOrThrow(Exit.findErrorOption(exit));
}

const networkFailure = new AiError.AiError({
  module: 'Test',
  method: 'generateText',
  reason: new AiError.NetworkError({
    reason: 'TransportError',
    method: 'POST',
    url: 'https://ai-gateway.vercel.sh/v1/messages',
  }),
});

describe('Classifier.classify', () => {
  test('a vacancy carries no note; the instructions go as system and the post as user', async () => {
    const model = answering({ verdict: 'vacancy', note: '' });

    const exit = await classify(publication(), model);

    assert.deepEqual(exit, Exit.succeed({ kind: 'vacancy' }));
    const [call] = model.calls;
    assert.ok(call);
    const [system, user] = call.prompt.content;
    assert.equal(system?.role, 'system');
    assert.equal(user?.role, 'user');
    assert.match(JSON.stringify(user), /Senior Frontend/u);
  });

  test('a post the model rejects is trash with the note of the model', async () => {
    const model = answering({
      verdict: 'not_vacancy',
      note: 'Автор ищет работу',
    });

    const exit = await classify(
      publication({
        connector: 'linkedin',
        content: 'Open to work as a frontend developer',
      }),
      model,
    );

    assert.deepEqual(
      exit,
      Exit.succeed({
        kind: 'not_vacancy',
        reason: 'trash',
        note: 'Автор ищет работу',
      }),
    );
  });

  test('a retryable failure is retried twice with a pause, then becomes ClassificationError with it as the cause', async () => {
    const model = fakeModel(() => Effect.fail(networkFailure));

    const exit = await run(
      model,
      Effect.gen(function* () {
        const fiber = yield* forkClassify(publication());
        yield* TestClock.adjust(Duration.seconds(1));
        assert.equal(model.calls.length, 1);
        yield* TestClock.adjust(Duration.seconds(10));
        return yield* Fiber.join(fiber);
      }),
    );

    const error = failure(exit);

    assert.ok(error instanceof ClassificationError);
    assert.equal(error.cause, networkFailure);
    assert.equal(model.calls.length, 3);
  });

  test('an answer off the schema is asked again, then becomes ClassificationError', async () => {
    const model = answering({ verdict: 'maybe', note: '' });

    const error = failure(
      await classify(publication(), model, Duration.seconds(10)),
    );

    assert.ok(error instanceof ClassificationError);
    assert.equal(model.calls.length, 3);
  });

  test('a model that does not answer within 60 s gives ClassificationError', async () => {
    const model = fakeModel(() => Effect.never);

    const exit = await run(
      model,
      Effect.gen(function* () {
        const fiber = yield* forkClassify(publication());
        yield* TestClock.adjust(Duration.seconds(59));
        assert.equal(fiber.pollUnsafe(), undefined);
        yield* TestClock.adjust(Duration.seconds(2));
        return yield* Fiber.join(fiber);
      }),
    );

    assert.ok(failure(exit) instanceof ClassificationError);
  });
});

describe('ClassifierModelLive', () => {
  test('asks the gateway for haiku with thinking disabled, 1024 tokens and the answer schema', async () => {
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
            content: [
              { type: 'text', text: '{"verdict":"vacancy","note":""}' },
            ],
            stop_reason: 'end_turn',
            stop_sequence: null,
            usage: { input_tokens: 100, output_tokens: 20 },
          }),
        ),
      );
    });
    const layer = Classifier.layerWithoutDependencies.pipe(
      Layer.provide(ClassifierModelLive),
      Layer.provide(AnthropicClient.layer({ apiUrl: 'https://gateway.test' })),
      Layer.provide(Layer.succeed(HttpClient.HttpClient, http)),
    );

    const result = await Effect.runPromise(
      Classifier.use((classifier) => classifier.classify(publication())).pipe(
        Effect.provide(layer),
      ),
    );

    assert.deepEqual(result, { kind: 'vacancy' });
    const [body] = requests;
    assert.ok(typeof body === 'object' && body !== null);
    assert.deepEqual(Reflect.get(body, 'thinking'), { type: 'disabled' });
    assert.equal(Reflect.get(body, 'model'), 'anthropic/claude-haiku-5.5');
    assert.match(
      JSON.stringify(Reflect.get(body, 'system')),
      /классифицируешь посты/u,
    );
    assert.equal(Reflect.get(body, 'max_tokens'), 1024);
    assert.match(
      JSON.stringify(Reflect.get(body, 'output_config')),
      /пост нанимает хотя бы на одну конкретную роль/u,
    );
  });
});
