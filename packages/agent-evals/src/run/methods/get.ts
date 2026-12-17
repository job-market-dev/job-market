import { Db, evalRuns } from '@job-market/database';
import { eq } from 'drizzle-orm';
import { Effect } from 'effect';

import { runSummaryOf } from '../internal/rows.ts';

export const get = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('EvalRuns.get')(function* (id: number) {
    const row = (yield* db
      .select()
      .from(evalRuns)
      .where(eq(evalRuns.id, id))).at(0);
    return row === undefined ? undefined : yield* runSummaryOf(row);
  });
});
