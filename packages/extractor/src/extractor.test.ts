import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Duration, Effect, Exit, Fiber, Layer, Option, Stream } from 'effect';
import { AiError, LanguageModel } from 'effect/ai';
import type { Response as AiResponse } from 'effect/ai';
import { TestClock } from 'effect/testing';

import { ExtractionError } from './extraction-error.ts';
import { Extractor } from './extractor.ts';
import { modelVacancy, publication, TREE } from './fixtures.test-utils.ts';
import type { ExtractedRole } from './normalize.ts';
import { OccupationTree } from './occupation-tree.ts';

type FakeModel = {
  readonly layer: Layer.Layer<LanguageModel.LanguageModel>;
  readonly calls: LanguageModel.ProviderOptions[];
};

function fakeModel(
  answer: () => Effect.Effect<AiResponse.PartEncoded[], AiError.AiError>,
): FakeModel {
  const calls: LanguageModel.ProviderOptions[] = [];
  const layer = Layer.effect(
    LanguageModel.LanguageModel,
    LanguageModel.make({
      generateText: (options) => {
        calls.push(options);
        return answer();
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

function extract(
  model: FakeModel,
  elapsed: Duration.Input = Duration.zero,
): Promise<Exit.Exit<readonly ExtractedRole[], ExtractionError>> {
  return Effect.runPromiseExit(
    Effect.gen(function* () {
      const fiber = yield* Extractor.use((extractor) =>
        extractor.extract(publication),
      ).pipe(Effect.forkChild);
      yield* TestClock.adjust(elapsed);
      return yield* Fiber.join(fiber);
    }).pipe(
      Effect.provide(
        Extractor.layerWithoutDependencies.pipe(
          Layer.provide(model.layer),
          Layer.provide(
            Layer.succeed(
              OccupationTree,
              OccupationTree.of({ load: Effect.succeed(TREE) }),
            ),
          ),
        ),
      ),
      Effect.provide(TestClock.layer()),
    ),
  );
}

function roles(
  exit: Exit.Exit<readonly ExtractedRole[], ExtractionError>,
): readonly ExtractedRole[] {
  assert.ok(Exit.isSuccess(exit), String(exit));
  return exit.value;
}

function failure(exit: Exit.Exit<unknown, ExtractionError>): ExtractionError {
  assert.ok(Exit.isFailure(exit));
  return Option.getOrThrow(Exit.findErrorOption(exit));
}

const ALL_RETRIES = Duration.seconds(10);

const networkFailure = new AiError.AiError({
  module: 'Test',
  method: 'generateText',
  reason: new AiError.NetworkError({
    reason: 'TransportError',
    method: 'POST',
    url: 'https://ai-gateway.vercel.sh/v1/messages',
  }),
});

describe('Extractor.extract', () => {
  test('returns a detailed role of schema version 2', async () => {
    const model = answering({ vacancies: [modelVacancy()] });

    const [role, ...rest] = roles(await extract(model));

    assert.equal(rest.length, 0);
    assert.ok(role !== undefined);
    assert.equal(role.schemaVersion, 2);
    assert.equal(role.occupationId, 'frontend');
    assert.equal(role.salaryMin, 70_000);
    assert.equal(role.salaryGross, true);
    assert.deepEqual(role.languages, [{ code: 'en', level: 'B2' }]);
    assert.deepEqual(
      role.places.map((place) => [place.role, place.city ?? place.region]),
      [
        ['hiring', 'ЕС'],
        ['office', 'Berlin'],
      ],
    );
  });

  test('the system prompt carries the occupation tree and the hiring regions, the user prompt the post', async () => {
    const model = answering({ vacancies: [modelVacancy()] });

    roles(await extract(model));

    const [call] = model.calls;
    assert.ok(call);
    const [system, user] = call.prompt.content;
    assert.equal(system?.role, 'system');
    assert.match(
      JSON.stringify(system),
      /it › engineering › frontend — Интерфейсы в браузере\./u,
    );
    assert.match(JSON.stringify(system), /European Union \(Евросоюз\)/u);
    assert.equal(user?.role, 'user');
    assert.match(JSON.stringify(user), /Senior Frontend/u);
  });

  test('roles keep the order of the answer and are normalized', async () => {
    const model = answering({
      vacancies: [
        modelVacancy({ skills: ['React', 'react'] }),
        modelVacancy({ title: ' QA Engineer ', occupation: 'it' }),
      ],
    });

    const result = roles(await extract(model));

    assert.deepEqual(
      result.map((role) => role.title),
      ['Senior Frontend', 'QA Engineer'],
    );
    assert.deepEqual(result[0]?.skills, ['React']);
  });

  test('a suggested occupation is kept only above a leaf', async () => {
    const model = answering({
      vacancies: [
        modelVacancy({ suggestedOccupation: 'Solidity-разработчик' }),
        modelVacancy({
          occupation: 'engineering',
          suggestedOccupation: 'Solidity-разработчик',
        }),
      ],
    });

    const result = roles(await extract(model));

    assert.deepEqual(
      result.map((role) => role.suggestedOccupation),
      [null, 'Solidity-разработчик'],
    );
  });

  for (const [name, answer] of [
    [
      'a node missing from the tree',
      { vacancies: [modelVacancy({ occupation: 'backend' })] },
    ],
    ['an answer without roles', { vacancies: [] }],
    [
      'a salary with min above max',
      {
        vacancies: [
          modelVacancy({
            salary: {
              min: 90_000,
              max: 70_000,
              currency: 'EUR',
              period: 'year',
              raw: '€90–70k',
              gross: null,
            },
          }),
        ],
      },
    ],
  ] as const) {
    test(`${name} is asked again, then becomes ExtractionError`, async () => {
      const model = answering(answer);

      const error = failure(await extract(model, ALL_RETRIES));

      assert.ok(error instanceof ExtractionError);
      assert.equal(model.calls.length, 3);
    });
  }

  test('a retryable failure is retried twice, then becomes ExtractionError with it as the cause', async () => {
    const model = fakeModel(() => Effect.fail(networkFailure));

    const error = failure(await extract(model, ALL_RETRIES));

    assert.equal(error.cause, networkFailure);
    assert.equal(model.calls.length, 3);
  });

  test('a model that does not answer in time gives ExtractionError', async () => {
    const model = fakeModel(() => Effect.never);

    const error = failure(await extract(model, Duration.seconds(61)));

    assert.ok(error instanceof ExtractionError);
  });
});
