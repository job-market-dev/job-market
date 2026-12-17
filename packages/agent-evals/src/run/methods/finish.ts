import { Db, evalRuns } from '@job-market/database';
import { eq, sql } from 'drizzle-orm';
import { Effect } from 'effect';

export const finish = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('EvalRuns.finish')(function* (
    id: number,
    error: string | null,
  ) {
    yield* db
      .update(evalRuns)
      .set({
        status: error === null ? 'finished' : 'failed',
        error,
        finishedAt: sql`now()`,
      })
      .where(eq(evalRuns.id, id));
  });
});
