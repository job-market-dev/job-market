import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  Cause,
  Duration,
  Effect,
  Exit,
  Fiber,
  Layer,
  Option,
  Stream,
} from 'effect';
import {
  AiError,
  AnthropicStructuredOutput,
  LanguageModel,
  Tool,
} from 'effect/ai';
import type { Response as AiResponse } from 'effect/ai';
import { TestClock } from 'effect/testing';

import {
  providerVacancyToParse,
  modelAnswer,
} from '../../spec/provider-vacancy.test-utils.ts';
import { Extractor } from '../extractor.ts';
import {
  MAX_MODEL_UNION_FIELDS,
  ModelVacancyFields,
} from '../internal/prompt.ts';

function fakeModel(
  answer: () => Effect.Effect<AiResponse.PartEncoded[], AiError.AiError>,
) {
  return Layer.effect(
    LanguageModel.LanguageModel,
    LanguageModel.make({
      generateText: answer,
      streamText: () => Stream.empty,
    }),
  );
}

function answering(output: unknown) {
  return fakeModel(() =>
    Effect.succeed([{ type: 'text', text: JSON.stringify(output) }]),
  );
}

function extract(
  model: Layer.Layer<LanguageModel.LanguageModel>,
  elapsed: Duration.Input = Duration.zero,
) {
  return Effect.runPromiseExit(
    Effect.gen(function* () {
      const fiber = yield* Extractor.use((extractor) =>
        extractor.extract(providerVacancyToParse(), []),
      ).pipe(Effect.forkChild);
      yield* TestClock.adjust(elapsed);
      return yield* Fiber.join(fiber);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Extractor.layerWithoutDependencies.pipe(Layer.provide(model)),
          TestClock.layer(),
        ),
      ),
    ),
  );
}

function failure<E>(exit: Exit.Exit<unknown, E>): E {
  assert.ok(Exit.isFailure(exit));
  return Option.getOrThrow(Exit.findErrorOption(exit));
}

describe('Extractor.extract', () => {
  test('returns the answer of the model', async () => {
    const exit = await extract(answering(modelAnswer()));

    assert.ok(Exit.isSuccess(exit), String(exit));
    assert.equal(exit.value.language, 'en');
  });

  for (const [name, answer] of [
    ['a language that is not ISO 639-1', modelAnswer({ language: 'eng' })],
    ['experience above 30 years', modelAnswer({ experienceYearsMin: 31 })],
    [
      'a seniority outside the list',
      { ...modelAnswer(), seniorities: ['staff'] },
    ],
  ] as const) {
    test(`an answer with ${name} fails the vacancy, not the database`, async () => {
      const error = failure(await extract(answering(answer)));

      assert.ok(AiError.isAiError(error));
      assert.ok(error.reason instanceof AiError.StructuredOutputError);
    });
  }

  test('a model that does not answer in 60 s is TimeoutError', async () => {
    const error = failure(
      await extract(
        fakeModel(() => Effect.never),
        Duration.seconds(61),
      ),
    );

    assert.ok(Cause.isTimeoutError(error));
  });
});

function unionFieldsOf(jsonSchema: unknown): number {
  if (typeof jsonSchema !== 'object' || jsonSchema === null) return 0;
  const isUnion =
    ('anyOf' in jsonSchema && Array.isArray(jsonSchema.anyOf)) ||
    ('type' in jsonSchema && Array.isArray(jsonSchema.type));
  const own = isUnion ? 1 : 0;
  return Object.values(jsonSchema).reduce<number>(
    (count, child) => count + unionFieldsOf(child),
    own,
  );
}

describe('ModelVacancyFields', () => {
  test(`has at most ${MAX_MODEL_UNION_FIELDS} fields with null or a union: Anthropic rejects more`, () => {
    const jsonSchema = Tool.getJsonSchemaFromSchema(ModelVacancyFields, {
      transformer: AnthropicStructuredOutput.toCodecAnthropic,
    });

    assert.ok(unionFieldsOf(jsonSchema) <= MAX_MODEL_UNION_FIELDS);
  });
});
