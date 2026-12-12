import { AnthropicClient, AnthropicLanguageModel } from '@effect/ai-anthropic';
import { VacancyFields } from '@job-market/vacancies';
import { Config, Context, Duration, Effect, Layer, Struct } from 'effect';
import { LanguageModel, Prompt } from 'effect/ai';
import { FetchHttpClient } from 'effect/http';

import { ExtractionError } from './extraction-error.ts';
import { RAW_JOB_INSTRUCTIONS, rawJobForModel } from './raw-job-prompt.ts';
import type { ClaimedRawJob } from './raw-job.ts';

const MODEL_CALL_TIMEOUT = Duration.seconds(60);

const EXTRACTOR_MODEL_ID = 'anthropic/claude-haiku-5.5';

export const ModelVacancyFields = VacancyFields.mapFields(
  Struct.omit(['title', 'company']),
);

const ExtractorModelLive = AnthropicLanguageModel.layer({
  model: EXTRACTOR_MODEL_ID,
  config: { thinking: { type: 'disabled' }, max_tokens: 8192 },
});

const AiGatewayClientLive = AnthropicClient.layerConfig({
  apiUrl: Config.succeed('https://ai-gateway.vercel.sh'),
  apiKey: Config.Redacted('AI_GATEWAY_API_KEY'),
}).pipe(Layer.provide(FetchHttpClient.layer));

export class RawJobExtractor extends Context.Service<RawJobExtractor>()(
  '@job-market/api-boards/RawJobExtractor',
  {
    make: Effect.gen(function* () {
      const model = yield* LanguageModel.LanguageModel;

      const extract = Effect.fn('RawJobExtractor.extract')(
        function* (rawJob: ClaimedRawJob) {
          const { value } = yield* model.generateObject({
            objectName: 'vacancy',
            schema: ModelVacancyFields,
            prompt: Prompt.make([
              { role: 'system', content: RAW_JOB_INSTRUCTIONS },
              {
                role: 'user',
                content: [{ type: 'text', text: rawJobForModel(rawJob) }],
              },
            ]),
          });
          return value;
        },
        Effect.timeout(MODEL_CALL_TIMEOUT),
        (effect, rawJob) =>
          Effect.mapError(
            effect,
            (cause) => new ExtractionError({ rawJobId: rawJob.id, cause }),
          ),
      );

      return { extract };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide(ExtractorModelLive),
    Layer.provide(AiGatewayClientLive),
  );
}
