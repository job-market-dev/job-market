import { Db } from '@job-market/database';
import { Context, Effect, Layer } from 'effect';

import { addTasks } from './methods/add-tasks.ts';
import { create } from './methods/create.ts';
import { finish } from './methods/finish.ts';
import { get } from './methods/get.ts';
import { list } from './methods/list.ts';
import { start } from './methods/start.ts';
import { task } from './methods/task.ts';

export class EvalRuns extends Context.Service<EvalRuns>()(
  '@job-market/agent-evals/EvalRuns',
  {
    make: Effect.gen(function* () {
      return {
        create: yield* create,
        list: yield* list,
        get: yield* get,
        start: yield* start,
        addTasks: yield* addTasks,
        task: yield* task,
        finish: yield* finish,
      };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide(Db.layer),
  );
}
