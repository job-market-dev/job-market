import { Db, providerVacancies } from '@job-market/database';
import { and, asc, eq, isNotNull } from 'drizzle-orm';
import { Effect } from 'effect';

import type { ParsedProviderVacancy } from '../types.ts';

export const loadParsed = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('ProviderVacancies.loadParsed')(function* () {
    const rows = yield* db
      .select({
        vacancyId: providerVacancies.vacancyId,
        content: providerVacancies.content,
      })
      .from(providerVacancies)
      .where(
        and(
          eq(providerVacancies.status, 'done'),
          isNotNull(providerVacancies.vacancyId),
        ),
      )
      .orderBy(asc(providerVacancies.id));
    return rows.flatMap(({ vacancyId, content }): ParsedProviderVacancy[] =>
      vacancyId === null ? [] : [{ vacancyId, content }],
    );
  });
});
