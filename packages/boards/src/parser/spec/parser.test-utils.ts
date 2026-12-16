import { Vacancies } from '@job-market/vacancies';
import { Effect, Layer } from 'effect';

import { ProviderVacancies } from '../../provider-vacancy/provider-vacancies.ts';
import { pollBoard } from '../../spec/poll.test-utils.ts';
import type { greenhouseJob } from '../../spec/poll.test-utils.ts';
import {
  modelAnswer,
  providerVacanciesOf,
} from '../../spec/provider-vacancy.test-utils.ts';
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

export const pollAndParse = Effect.fn('pollAndParse')(function* (
  boardId: string,
  jobs: readonly ReturnType<typeof greenhouseJob>[],
) {
  yield* pollBoard(boardId, jobs);
  const polled = yield* providerVacanciesOf(boardId);
  yield* Effect.forEach(
    polled,
    (row) => parse(row.id, () => Effect.succeed(modelAnswer())),
    { concurrency: 1, discard: true },
  );
  return yield* providerVacanciesOf(boardId);
});
