import { Db, evalTrials } from '@job-market/database';
import { count, inArray } from 'drizzle-orm';
import { Effect } from 'effect';

import type { TrialCount } from '../types.ts';

export const countsByRun = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('EvalTrials.countsByRun')(function* (
    runIds: readonly number[],
  ) {
    if (runIds.length === 0) return [];
    const rows: readonly TrialCount[] = yield* db
      .select({
        runId: evalTrials.runId,
        config: evalTrials.config,
        status: evalTrials.status,
        verdict: evalTrials.verdict,
        count: count(),
      })
      .from(evalTrials)
      .where(inArray(evalTrials.runId, [...runIds]))
      .groupBy(
        evalTrials.runId,
        evalTrials.config,
        evalTrials.status,
        evalTrials.verdict,
      );
    return rows;
  });
});
