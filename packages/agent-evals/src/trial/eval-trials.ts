import { Db } from '@job-market/database';
import { Context, Effect, Layer } from 'effect';

import { closeUnfinished } from './methods/close-unfinished.ts';
import { countsByRun } from './methods/counts-by-run.ts';
import { get } from './methods/get.ts';
import { listByRun } from './methods/list-by-run.ts';
import { queue } from './methods/queue.ts';
import { record } from './methods/record.ts';
import { start } from './methods/start.ts';

export class EvalTrials extends Context.Service<EvalTrials>()(
  '@job-market/agent-evals/EvalTrials',
  {
    make: Effect.gen(function* () {
      return {
        queue: yield* queue,
        start: yield* start,
        record: yield* record,
        closeUnfinished: yield* closeUnfinished,
        listByRun: yield* listByRun,
        countsByRun: yield* countsByRun,
        get: yield* get,
      };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide(Db.layer),
  );
}
