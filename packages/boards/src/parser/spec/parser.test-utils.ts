import { Vacancies } from '@job-market/vacancies';
import { Effect, Layer } from 'effect';

import { ProviderVacancies } from '../../provider-vacancy/provider-vacancies.ts';
import { Extractor } from '../extractor.ts';
import { Parser } from '../parser.ts';

type Extract = Parameters<typeof Extractor.of>[0]['extract'];

export const tables = Layer.mergeAll(
  ProviderVacancies.layerWithoutDependencies,
  Vacancies.layerWithoutDependencies,
);

export function parse(providerVacancyId: string, extract: Extract) {
  const parser = Parser.layerWithoutDependencies.pipe(
    Layer.provide([
      tables,
      Layer.succeed(Extractor, Extractor.of({ extract })),
    ]),
  );
  return Parser.use((service) => service.parse(providerVacancyId)).pipe(
    Effect.provide(parser),
  );
}
