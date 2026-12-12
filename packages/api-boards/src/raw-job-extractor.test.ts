import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Duration, Effect, Exit, Fiber, Layer, Option, Stream } from 'effect';
import { LanguageModel } from 'effect/ai';
import type { AiError, Response as AiResponse } from 'effect/ai';
import { TestClock } from 'effect/testing';

import { ExtractionError } from './extraction-error.ts';
import { RawJobExtractor } from './raw-job-extractor.ts';
import { claimedRawJob, modelAnswer } from './raw-job.test-utils.ts';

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
      const fiber = yield* RawJobExtractor.use((extractor) =>
        extractor.extract(claimedRawJob()),
      ).pipe(Effect.forkChild);
      yield* TestClock.adjust(elapsed);
      return yield* Fiber.join(fiber);
    }).pipe(
      Effect.provide(
        RawJobExtractor.layerWithoutDependencies.pipe(Layer.provide(model)),
      ),
      Effect.provide(TestClock.layer()),
    ),
  );
}

function extractionError(exit: Exit.Exit<unknown, ExtractionError>) {
  assert.ok(Exit.isFailure(exit));
  const error = Option.getOrThrow(Exit.findErrorOption(exit));
  assert.ok(error instanceof ExtractionError);
  return error;
}

describe('RawJobExtractor.extract', () => {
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
    test(`an answer with ${name} is ExtractionError, not a database error`, async () => {
      const error = extractionError(await extract(answering(answer)));

      assert.equal(error.rawJobId, claimedRawJob().id);
    });
  }

  test('a model that does not answer in 60 s is ExtractionError', async () => {
    extractionError(
      await extract(
        fakeModel(() => Effect.never),
        Duration.seconds(61),
      ),
    );
  });
});
