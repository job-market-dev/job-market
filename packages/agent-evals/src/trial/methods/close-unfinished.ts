import { Db, evalTrials } from '@job-market/database';
import { and, eq, ne, sql } from 'drizzle-orm';
import { Effect } from 'effect';

export const closeUnfinished = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('EvalTrials.closeUnfinished')(function* (runId: number) {
    const closed = yield* db
      .update(evalTrials)
      .set({ status: 'done', verdict: 'error', finishedAt: sql`now()` })
      .where(and(eq(evalTrials.runId, runId), ne(evalTrials.status, 'done')))
      .returning({ id: evalTrials.id });
    return closed.length;
  });
});
