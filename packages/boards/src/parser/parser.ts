import { Db } from '@job-market/database';
import { Vacancies } from '@job-market/vacancies';
import { Context, Effect, Layer } from 'effect';

import { ProviderVacancies } from '../provider-vacancy/provider-vacancies.ts';
import { Extractor } from './extractor.ts';
import { parse } from './methods/parse.ts';

export type ParseReport = 'done' | 'failed' | 'skipped';

export class Parser extends Context.Service<Parser>()(
  '@job-market/boards/Parser',
  {
    make: Effect.gen(function* () {
      return {
        parse: yield* parse,
      };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide([
      Db.layer,
      ProviderVacancies.layer,
      Vacancies.layer,
      Extractor.layer,
    ]),
  );
}
