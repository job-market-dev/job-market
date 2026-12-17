import { Db } from '@job-market/database';
import { Context, Effect, Layer } from 'effect';

import { archive } from './methods/archive.ts';
import { create } from './methods/create.ts';
import { get } from './methods/get.ts';
import { list } from './methods/list.ts';
import { update } from './methods/update.ts';

export class EvalConfigs extends Context.Service<EvalConfigs>()(
  '@job-market/agent-evals/EvalConfigs',
  {
    make: Effect.gen(function* () {
      return {
        list: yield* list,
        get: yield* get,
        create: yield* create,
        update: yield* update,
        archive: yield* archive,
      };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide(Db.layer),
  );
}
