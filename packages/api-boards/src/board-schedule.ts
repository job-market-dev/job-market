import { Db, boards } from '@job-market/database';
import { and, asc, eq, lte, sql } from 'drizzle-orm';
import { DateTime, Effect } from 'effect';

export const claimDueBoards = Effect.fn('claimDueBoards')(function* (
  limit: number,
) {
  const db = yield* Db;
  const now = DateTime.toDateUtc(yield* DateTime.now);
  const due = db.$with('due').as(
    db
      .select({ id: boards.id, dueAt: boards.nextRunAt })
      .from(boards)
      .where(and(eq(boards.enabled, true), lte(boards.nextRunAt, now)))
      .orderBy(asc(boards.nextRunAt), asc(boards.id))
      .limit(limit)
      .for('update', { skipLocked: true }),
  );
  const claimed = yield* db
    .with(due)
    .update(boards)
    .set({
      nextRunAt: sql`${now.toISOString()}::timestamptz + ${boards.intervalMinutes} * interval '1 minute'`,
    })
    .from(due)
    .where(eq(boards.id, due.id))
    .returning({
      id: boards.id,
      provider: boards.provider,
      url: boards.url,
      dueAt: due.dueAt,
    });
  return claimed
    .toSorted(
      (a, b) =>
        a.dueAt.getTime() - b.dueAt.getTime() || a.id.localeCompare(b.id),
    )
    .map(({ id, provider, url }) => ({ id, provider, url }));
});
