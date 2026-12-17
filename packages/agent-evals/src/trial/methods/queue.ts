import { Db, evalTrials } from '@job-market/database';
import { Effect } from 'effect';

import type { TrialKey } from '../types.ts';

export const queue = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('EvalTrials.queue')(function* (
    runId: number,
    keys: readonly TrialKey[],
  ) {
    if (keys.length === 0) return;
    yield* db
      .insert(evalTrials)
      .values(keys.map((key) => ({ runId, ...key })))
      .onConflictDoNothing();
  });
});
