import { Db, providerVacancies } from '@job-market/database';
import { and, eq, notInArray, sql } from 'drizzle-orm';
import { Effect } from 'effect';

import { IS_OPEN } from '../provider-vacancy-sql.ts';
import type { ClosedProviderVacancies } from '../provider-vacancy.ts';

function closedOf(
  rows: readonly { readonly vacancyId: string | null }[],
): ClosedProviderVacancies {
  return {
    closed: rows.length,
    vacancyIds: rows.flatMap((row) =>
      row.vacancyId === null ? [] : [row.vacancyId],
    ),
  };
}

export const closeMissing = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('ProviderVacancies.closeMissing')(function* (
    boardId: string,
    externalIds: readonly string[],
  ) {
    const rows = yield* db
      .update(providerVacancies)
      .set({ closedAt: sql`now()`, updatedAt: sql`now()` })
      .where(
        and(
          eq(providerVacancies.boardId, boardId),
          IS_OPEN,
          notInArray(providerVacancies.externalId, [...externalIds]),
        ),
      )
      .returning({ vacancyId: providerVacancies.vacancyId });
    return closedOf(rows);
  });
});
