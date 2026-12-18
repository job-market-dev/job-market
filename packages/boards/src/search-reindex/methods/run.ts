import { Vacancies } from '@job-market/vacancies';
import { Effect } from 'effect';

import { ProviderVacancies } from '../../provider-vacancy/provider-vacancies.ts';
import type { SearchReindexRun } from '../types.ts';

const REINDEX_CONCURRENCY = 5;

export const run = Effect.gen(function* () {
  const providerVacancies = yield* ProviderVacancies;
  const vacancies = yield* Vacancies.Vacancies;
  return Effect.fn('SearchReindex.run')(function* () {
    const parsed = yield* providerVacancies.loadParsed();
    yield* Effect.forEach(
      parsed,
      ({ vacancyId, content }) => vacancies.reindexSearch(vacancyId, content),
      { concurrency: REINDEX_CONCURRENCY, discard: true },
    );
    return { vacancies: parsed.length } satisfies SearchReindexRun;
  });
});
