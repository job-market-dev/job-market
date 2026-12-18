import { Db, evalTrials } from '@job-market/database';
import { sql } from 'drizzle-orm';
import { Effect } from 'effect';

import type { TrialRecord } from '../schemas.ts';

export const record = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('EvalTrials.record')(function* (
    runId: number,
    trial: TrialRecord,
    jobUrl: string | null,
  ) {
    const { result } = trial;
    const values = {
      status: 'done' as const,
      verdict: result.verdict,
      result,
      files: trial.files,
      log: trial.log,
      outputs: trial.outputs,
      jobUrl,
      finishedAt: sql`now()`,
    };
    yield* db
      .insert(evalTrials)
      .values({
        runId,
        task: result.task,
        config: result.config,
        repeat: result.repeat,
        ...values,
      })
      .onConflictDoUpdate({
        target: [
          evalTrials.runId,
          evalTrials.task,
          evalTrials.config,
          evalTrials.repeat,
        ],
        set: values,
      });
  });
});
