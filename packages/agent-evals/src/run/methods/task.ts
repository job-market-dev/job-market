import { Db, evalRunTasks } from '@job-market/database';
import { and, eq } from 'drizzle-orm';
import { Effect } from 'effect';

import { runTaskOf } from '../internal/rows.ts';

export const task = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('EvalRuns.task')(function* (runId: number, taskId: string) {
    const row = (yield* db
      .select()
      .from(evalRunTasks)
      .where(
        and(eq(evalRunTasks.runId, runId), eq(evalRunTasks.task, taskId)),
      )).at(0);
    return row === undefined ? undefined : yield* runTaskOf(row);
  });
});
