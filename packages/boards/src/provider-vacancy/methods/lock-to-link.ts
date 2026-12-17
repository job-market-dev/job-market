import { Db, providerVacancies } from '@job-market/database';
import { and } from 'drizzle-orm';
import { Effect } from 'effect';

import { IS_OPEN, pendingWithHash } from '../provider-vacancy-sql.ts';
import { ProviderVacancyAlreadyParsed } from '../provider-vacancy.ts';

export const lockToLink = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('ProviderVacancies.lockToLink')(function* (
    providerVacancyId: string,
    contentHash: string,
  ) {
    const locked = yield* db
      .select({ id: providerVacancies.id })
      .from(providerVacancies)
      .where(and(pendingWithHash(providerVacancyId, contentHash), IS_OPEN))
      .for('update');
    if (locked.length === 0)
      return yield* new ProviderVacancyAlreadyParsed({ providerVacancyId });
  });
});
