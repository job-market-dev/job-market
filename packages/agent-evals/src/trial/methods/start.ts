import { Db, evalTrials } from '@job-market/database';
import { sql } from 'drizzle-orm';
import { Effect } from 'effect';

import type { TrialKey } from '../types.ts';

export const start = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('EvalTrials.start')(function* (
    runId: number,
    key: TrialKey,
    jobUrl: string | null,
  ) {
    yield* db
      .insert(evalTrials)
      .values({
        runId,
        ...key,
        status: 'running',
        jobUrl,
        startedAt: sql`now()`,
      })
      .onConflictDoUpdate({
        target: [
          evalTrials.runId,
          evalTrials.task,
          evalTrials.config,
          evalTrials.repeat,
        ],
        set: { status: 'running', jobUrl, startedAt: sql`now()` },
      });
  });
});
