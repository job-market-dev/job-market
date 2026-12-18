import { Db, evalTrials } from '@job-market/database';
import { eq } from 'drizzle-orm';
import { Effect } from 'effect';

import { trialDetailOf } from '../internal/rows.ts';

export const get = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('EvalTrials.get')(function* (id: number) {
    const row = (yield* db
      .select()
      .from(evalTrials)
      .where(eq(evalTrials.id, id))).at(0);
    return row === undefined ? undefined : yield* trialDetailOf(row);
  });
});
