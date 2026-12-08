import { AnthropicClient, AnthropicLanguageModel } from '@effect/ai-anthropic';
import { formatPublication } from '@job-market/publication-text';
import type { PublicationForModel } from '@job-market/publication-text';
import { Config, Context, Duration, Effect, Layer, Schedule } from 'effect';
import { LanguageModel, Prompt } from 'effect/ai';
import { FetchHttpClient } from 'effect/http';

import { ExtractionError } from './extraction-error.ts';
import { toRole } from './normalize.ts';
import type { ExtractedRole } from './normalize.ts';
import { OccupationTree } from './occupation-tree.ts';
import { extractorInstructions } from './prompt.ts';
import { vacancySchema } from './vacancy.ts';

const RETRIES_OF_RETRYABLE_FAILURE = 2;
const FIRST_RETRY_DELAY = Duration.seconds(2);
const CALL_TIMEOUT = Duration.seconds(60);

export const EXTRACTOR_MODEL_ID = 'anthropic/claude-haiku-5.5';

export const ExtractorModelLive = AnthropicLanguageModel.layer({
  model: EXTRACTOR_MODEL_ID,
  config: { thinking: { type: 'disabled' }, max_tokens: 16_384 },
});

export const AiGatewayClientLive = AnthropicClient.layerConfig({
  apiUrl: Config.succeed('https://ai-gateway.vercel.sh'),
  apiKey: Config.Redacted('AI_GATEWAY_API_KEY').pipe(
    Config.orElse(() => Config.Redacted('VERCEL_OIDC_TOKEN')),
  ),
}).pipe(Layer.provide(FetchHttpClient.layer));

export class Extractor extends Context.Service<Extractor>()(
  '@job-market/extractor/Extractor',
  {
    make: Effect.gen(function* () {
      const model = yield* LanguageModel.LanguageModel;
      const occupationTree = yield* OccupationTree;

      return {
        extract: Effect.fn('Extractor.extract')(function* (
          publication: PublicationForModel,
        ) {
          const tree = yield* occupationTree.load;
          const { value } = yield* model
            .generateObject({
              objectName: 'vacancies',
              schema: vacancySchema(tree),
              prompt: Prompt.make([
                { role: 'system', content: extractorInstructions(tree) },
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
              Effect.mapError((cause) => new ExtractionError({ cause })),
            );
          return value.vacancies.map((vacancy): ExtractedRole =>
            toRole(tree, vacancy),
          );
        }),
      };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide(ExtractorModelLive),
    Layer.provide(AiGatewayClientLive),
    Layer.provide(OccupationTree.layer),
  );
}
