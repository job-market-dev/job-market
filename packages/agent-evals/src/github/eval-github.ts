import { Context, Effect, Layer } from 'effect';
import { FetchHttpClient } from 'effect/http';

import { dispatch } from './methods/dispatch.ts';
import { fileText } from './methods/file-text.ts';
import { layerFiles } from './methods/layer-files.ts';
import { tasks } from './methods/tasks.ts';

export class EvalGitHub extends Context.Service<EvalGitHub>()(
  '@job-market/agent-evals/EvalGitHub',
  {
    make: Effect.gen(function* () {
      return {
        tasks: yield* tasks,
        layerFiles: yield* layerFiles,
        fileText: yield* fileText,
        dispatch: yield* dispatch,
      };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide(FetchHttpClient.layer),
  );
}
