import { Db, vacancies } from '@job-market/database';
import type { VacancyClosedReason } from '@job-market/database/values';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { Effect } from 'effect';

export const closeVacancies = Effect.fn('Vacancies.close')(function* (
  vacancyIds: readonly string[],
  reason: VacancyClosedReason,
) {
  if (vacancyIds.length === 0) return;
  const db = yield* Db;
  yield* db
    .update(vacancies)
    .set({ closedAt: sql`now()`, closedReason: reason, updatedAt: sql`now()` })
    .where(and(inArray(vacancies.id, vacancyIds), isNull(vacancies.closedAt)));
});

export const reopenGoneVacancies = Effect.fn('Vacancies.reopen')(function* (
  vacancyIds: readonly string[],
) {
  if (vacancyIds.length === 0) return;
  const db = yield* Db;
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
