import { Db, evalRuns } from '@job-market/database';
import { desc } from 'drizzle-orm';
import { Effect } from 'effect';

import { runSummaryOf } from '../internal/rows.ts';

const RUNS_ON_PAGE = 100;

export const list = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('EvalRuns.list')(function* () {
    const rows = yield* db
      .select()
      .from(evalRuns)
      .orderBy(desc(evalRuns.id))
      .limit(RUNS_ON_PAGE);
    return yield* Effect.forEach(rows, runSummaryOf, {
      concurrency: 'unbounded',
    });
  });
});
