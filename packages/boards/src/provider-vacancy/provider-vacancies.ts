import { Db } from '@job-market/database';
import { Context, Effect, Layer } from 'effect';

import { closeMissing } from './methods/close-missing.ts';
import { link } from './methods/link.ts';
import { loadParsed } from './methods/load-parsed.ts';
import { load } from './methods/load.ts';
import { lockToLink } from './methods/lock-to-link.ts';
import { markFailed } from './methods/mark-failed.ts';
import { upsert } from './methods/upsert.ts';

export class ProviderVacancies extends Context.Service<ProviderVacancies>()(
  '@job-market/boards/ProviderVacancies',
  {
    make: Effect.gen(function* () {
      return {
        upsert: yield* upsert,
        closeMissing: yield* closeMissing,
        load: yield* load,
        lockToLink: yield* lockToLink,
        link: yield* link,
        markFailed: yield* markFailed,
        loadParsed: yield* loadParsed,
      };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide(Db.layer),
  );
}
