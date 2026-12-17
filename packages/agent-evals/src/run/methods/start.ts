import { Db, evalRuns } from '@job-market/database';
import { eq, sql } from 'drizzle-orm';
import { Effect } from 'effect';

import { runSummaryOf } from '../internal/rows.ts';
import type { RunPlan } from '../types.ts';

export const start = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('EvalRuns.start')(function* (
    id: number,
    githubRunUrl: string | null,
  ) {
    const row = (yield* db
      .update(evalRuns)
      .set({
        status: 'running',
        githubRunUrl,
        startedAt: sql`now()`,
        error: null,
      })
      .where(eq(evalRuns.id, id))
      .returning()).at(0);
    if (row === undefined)
      return yield* Effect.die(new Error(`Прогона #${id} нет в базе`));
    const run = yield* runSummaryOf(row);
    const plan: RunPlan = {
      id: run.id,
      tasks: run.tasks,
      repeats: run.repeats,
      configs: run.configs,
    };
    return plan;
  });
});
