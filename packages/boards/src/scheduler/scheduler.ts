import { Context, Effect, Layer } from 'effect';

import { Boards } from '../board/boards.ts';
import { Fetcher } from '../fetcher/fetcher.ts';
import { run } from './methods/run.ts';

export class Scheduler extends Context.Service<Scheduler>()(
  '@job-market/boards/Scheduler',
  {
    make: Effect.gen(function* () {
      return {
        run: yield* run,
      };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide([Boards.layer, Fetcher.layer]),
  );
}
