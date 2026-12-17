import { AnthropicClient, AnthropicLanguageModel } from '@effect/ai-anthropic';
import { Config, Context, Effect, Layer } from 'effect';
import { FetchHttpClient } from 'effect/http';

import { extract } from './methods/extract.ts';

const EXTRACTOR_MODEL_ID = 'anthropic/claude-haiku-5.5';

const ExtractorModelLive = AnthropicLanguageModel.layer({
  model: EXTRACTOR_MODEL_ID,
  config: { thinking: { type: 'disabled' }, max_tokens: 8192 },
});

const AiGatewayClientLive = AnthropicClient.layerConfig({
  apiUrl: Config.succeed('https://ai-gateway.vercel.sh'),
  apiKey: Config.Redacted('AI_GATEWAY_API_KEY'),
}).pipe(Layer.provide(FetchHttpClient.layer));

export class Extractor extends Context.Service<Extractor>()(
  '@job-market/boards/Extractor',
  {
    make: Effect.gen(function* () {
      return {
        extract: yield* extract,
      };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide(ExtractorModelLive),
    Layer.provide(AiGatewayClientLive),
  );
}
