import { Db, vacancies } from '@job-market/database';
import type { VacancyClosedReason } from '@job-market/database/values';
import { and, inArray, isNull, sql } from 'drizzle-orm';
import { Effect } from 'effect';

export const close = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('Vacancies.close')(function* (
    vacancyIds: readonly string[],
    reason: VacancyClosedReason,
  ) {
    if (vacancyIds.length === 0) return;
    yield* db
      .update(vacancies)
      .set({
        closedAt: sql`now()`,
        closedReason: reason,
        updatedAt: sql`now()`,
      })
      .where(
        and(inArray(vacancies.id, vacancyIds), isNull(vacancies.closedAt)),
      );
  });
});
