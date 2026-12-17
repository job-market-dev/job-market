import { Db, providerVacancies } from '@job-market/database';
import { eq } from 'drizzle-orm';
import { Effect } from 'effect';

import { PARSE_FINISHED } from '../internal/provider-vacancy-sql.ts';

export const link = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('ProviderVacancies.link')(function* (
    providerVacancyId: string,
    vacancyId: string,
  ) {
    yield* db
      .update(providerVacancies)
      .set({ ...PARSE_FINISHED, vacancyId, status: 'done' })
      .where(eq(providerVacancies.id, providerVacancyId));
  });
});
