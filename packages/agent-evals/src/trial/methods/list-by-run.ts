import { Db, evalTrials } from '@job-market/database';
import { asc, eq } from 'drizzle-orm';
import { Effect } from 'effect';

import { trialSummaryOf } from '../internal/rows.ts';

export const listByRun = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('EvalTrials.listByRun')(function* (runId: number) {
    const rows = yield* db
      .select({
        id: evalTrials.id,
        runId: evalTrials.runId,
        task: evalTrials.task,
        config: evalTrials.config,
        repeat: evalTrials.repeat,
        status: evalTrials.status,
        verdict: evalTrials.verdict,
        result: evalTrials.result,
        jobUrl: evalTrials.jobUrl,
        startedAt: evalTrials.startedAt,
        finishedAt: evalTrials.finishedAt,
      })
      .from(evalTrials)
      .where(eq(evalTrials.runId, runId))
      .orderBy(
        asc(evalTrials.task),
        asc(evalTrials.config),
        asc(evalTrials.repeat),
      );
    return yield* Effect.forEach(rows, trialSummaryOf, {
      concurrency: 'unbounded',
    });
  });
});
