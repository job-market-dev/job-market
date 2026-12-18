import { Db } from '@job-market/database';
import { Context, Effect, Layer } from 'effect';

import { claimDue } from './methods/claim-due.ts';
import { load } from './methods/load.ts';
import { recordPoll } from './methods/record-poll.ts';

export class Boards extends Context.Service<Boards>()(
  '@job-market/boards/Boards',
  {
    make: Effect.gen(function* () {
      return {
        claimDue: yield* claimDue,
        load: yield* load,
        recordPoll: yield* recordPoll,
      };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide(Db.layer),
  );
}
