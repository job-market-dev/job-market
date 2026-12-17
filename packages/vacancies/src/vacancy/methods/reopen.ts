import { Db, vacancies } from '@job-market/database';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { Effect } from 'effect';

export const reopen = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('Vacancies.reopen')(function* (
    vacancyIds: readonly string[],
  ) {
    if (vacancyIds.length === 0) return;
    yield* db
      .update(vacancies)
      .set({ closedAt: null, closedReason: null, updatedAt: sql`now()` })
      .where(
        and(
          inArray(vacancies.id, vacancyIds),
          eq(vacancies.closedReason, 'gone'),
        ),
      );
  });
});
