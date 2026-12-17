import { Db, providerVacancies } from '@job-market/database';
import { Effect } from 'effect';

import {
  PARSE_FINISHED,
  pendingWithHash,
} from '../internal/provider-vacancy-sql.ts';

export const markFailed = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('ProviderVacancies.markFailed')(function* (
    providerVacancyId: string,
    contentHash: string,
    error: Error,
  ) {
    const marked = yield* db
      .update(providerVacancies)
      .set({
        ...PARSE_FINISHED,
        status: 'failed',
        lastError: error.message,
      })
      .where(pendingWithHash(providerVacancyId, contentHash))
      .returning({ id: providerVacancies.id });
    return marked.length > 0;
  });
});
