import { Db, boards } from '@job-market/database';
import { and, asc, eq, lte, sql } from 'drizzle-orm';
import { DateTime, Effect } from 'effect';

const CLAIM_LEASE_MINUTES = 60;

export const claimDue = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('Boards.claimDue')(function* (limit: number) {
    const current = yield* DateTime.now;
    const now = DateTime.toDate(current);
    const leaseEnd = DateTime.toDate(
      DateTime.add(current, { minutes: CLAIM_LEASE_MINUTES }),
    );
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
        nextRunAt: leaseEnd,
        updatedAt: sql`now()`,
      })
      .where(sql`${boards.id} = any(array(${dueBoardIds}))`)
      .returning();
  });
});
