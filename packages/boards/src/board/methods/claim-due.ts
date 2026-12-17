import { Db, boards } from '@job-market/database';
import { and, asc, eq, lte, sql } from 'drizzle-orm';
import { DateTime, Effect } from 'effect';

export const claimDue = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('Boards.claimDue')(function* (limit: number) {
    const now = DateTime.toDate(yield* DateTime.now);
    const dueBoardIds = db
      .select({ id: boards.id })
      .from(boards)
      .where(and(eq(boards.enabled, true), lte(boards.nextRunAt, now)))
      .orderBy(asc(boards.nextRunAt), asc(boards.id))
      .limit(limit)
      .for('update', { skipLocked: true });
    return yield* db
      .update(boards)
      .set({
        nextRunAt: sql`${now.toISOString()}::timestamptz + make_interval(mins => ${boards.intervalMinutes})`,
        updatedAt: sql`now()`,
      })
      .where(sql`${boards.id} = any(array(${dueBoardIds}))`)
      .returning();
  });
});
