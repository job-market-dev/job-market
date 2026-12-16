import { Db } from '@job-market/database';
import { Context, Effect, Layer } from 'effect';

import { facets } from './facets.method.ts';
import { list } from './list.method.ts';
import { loadOccupationLeaves } from './load-occupation-leaves.method.ts';
import { locatePlaces } from './locate-places.method.ts';
import { save } from './save.method.ts';

export class Vacancies extends Context.Service<Vacancies>()(
  '@job-market/vacancies/Vacancies',
  {
    make: Effect.gen(function* () {
      return {
        loadOccupationLeaves: yield* loadOccupationLeaves,
        locatePlaces: yield* locatePlaces,
        save: yield* save,
        list: yield* list,
        facets: yield* facets,
      };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide(Db.layer),
  );
}
