import { AnthropicClient, AnthropicLanguageModel } from '@effect/ai-anthropic';
import { formatPublication } from '@job-market/publication-text';
import type { PublicationForModel } from '@job-market/publication-text';
import { Config, Context, Duration, Effect, Layer, Schedule } from 'effect';
import { LanguageModel, Prompt } from 'effect/ai';
import { FetchHttpClient } from 'effect/http';

import { ClassificationError } from './classification-error.ts';
import { ModelAnswer } from './classification.ts';
import type { Classification } from './classification.ts';
import { CLASSIFIER_INSTRUCTIONS } from './prompt.ts';

const RETRIES_OF_RETRYABLE_FAILURE = 2;
const FIRST_RETRY_DELAY = Duration.seconds(2);
const CALL_TIMEOUT = Duration.seconds(60);

export const ClassifierModelLive = AnthropicLanguageModel.layer({
  model: 'anthropic/claude-haiku-5.5',
  config: { thinking: { type: 'disabled' }, max_tokens: 1024 },
});

const AiGatewayClientLive = AnthropicClient.layerConfig({
  apiUrl: Config.succeed('https://ai-gateway.vercel.sh'),
  apiKey: Config.Redacted('AI_GATEWAY_API_KEY').pipe(
    Config.orElse(() => Config.Redacted('VERCEL_OIDC_TOKEN')),
  ),
}).pipe(Layer.provide(FetchHttpClient.layer));

type ClassifierShape = {
  readonly classify: (
    publication: PublicationForModel,
  ) => Effect.Effect<Classification, ClassificationError>;
};

export class Classifier extends Context.Service<Classifier, ClassifierShape>()(
  '@job-market/classifier/Classifier',
  {
    make: Effect.gen(function* () {
      const model = yield* LanguageModel.LanguageModel;

      return {
        classify: Effect.fn('Classifier.classify')(function* (
          publication: PublicationForModel,
        ) {
          const { value } = yield* model
            .generateObject({
              objectName: 'classification',
              schema: ModelAnswer,
              prompt: Prompt.make([
                { role: 'system', content: CLASSIFIER_INSTRUCTIONS },
                {
                  role: 'user',
                  content: [
                    { type: 'text', text: formatPublication(publication) },
                  ],
                },
              ]),
            })
            .pipe(
              Effect.retry({
                while: (error) => error.isRetryable,
                schedule: Schedule.exponential(FIRST_RETRY_DELAY),
                times: RETRIES_OF_RETRYABLE_FAILURE,
              }),
              Effect.timeout(CALL_TIMEOUT),
              Effect.mapError((cause) => new ClassificationError({ cause })),
            );
          if (value.verdict === 'vacancy') return { kind: 'vacancy' };
          return {
            kind: 'not_vacancy',
            reason: 'trash',
            note: value.note,
          };
        }),
      };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide(ClassifierModelLive),
    Layer.provide(AiGatewayClientLive),
  );
}
