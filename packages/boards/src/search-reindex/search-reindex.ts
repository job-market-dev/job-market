import { Vacancies } from '@job-market/vacancies';
import { Context, Effect, Layer } from 'effect';

import { ProviderVacancies } from '../provider-vacancy/provider-vacancies.ts';
import { run } from './methods/run.ts';

export class SearchReindex extends Context.Service<SearchReindex>()(
  '@job-market/boards/SearchReindex',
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
    Layer.provide([ProviderVacancies.layer, Vacancies.Vacancies.layer]),
  );
}
