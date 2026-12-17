import { Db } from '@job-market/database';
import { Context, Effect, Layer } from 'effect';

import { CurrencyRates } from '../currency-rate/currency-rates.ts';
import { facets } from './methods/facets.ts';
import { list } from './methods/list.ts';
import { loadOccupationLeaves } from './methods/load-occupation-leaves.ts';
import { locatePlaces } from './methods/locate-places.ts';
import { save } from './methods/save.ts';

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
    Layer.provide([Db.layer, CurrencyRates.layer]),
  );
}
