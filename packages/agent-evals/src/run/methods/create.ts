import { Db, evalRuns } from '@job-market/database';
import { and, desc, gt, inArray, sql } from 'drizzle-orm';
import { Effect } from 'effect';

import { ACTIVE_RUN_HOURS, TRIAL_LIMIT } from '../constants.ts';
import { RunNotAllowed } from '../errors.ts';
import { trialCount } from '../functions.ts';
import type { NewRun } from '../schemas.ts';

export const create = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('EvalRuns.create')(function* (run: NewRun) {
    const trials = trialCount(run);
    if (trials > TRIAL_LIMIT)
      return yield* new RunNotAllowed({
        reason: `В прогоне ${trials} попыток, можно не больше ${TRIAL_LIMIT}`,
      });
    return yield* db.transaction(() =>
      Effect.gen(function* () {
        yield* db.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext('evals.runs.create'))`,
        );
        return yield* insertIfIdle(run);
      }),
    );
  });

  function* insertIfIdle(run: NewRun) {
    const active = (yield* db
      .select({ id: evalRuns.id })
      .from(evalRuns)
      .where(
        and(
          inArray(evalRuns.status, ['queued', 'running']),
          gt(
            evalRuns.createdAt,
            sql`now() - make_interval(hours => ${ACTIVE_RUN_HOURS})`,
          ),
        ),
      )
      .orderBy(desc(evalRuns.id))
      .limit(1)).at(0);
    if (active !== undefined)
      return yield* new RunNotAllowed({
        reason: `Ещё идёт прогон #${active.id}: одновременно идёт только один`,
      });
    const created = (yield* db
      .insert(evalRuns)
      .values({
        goal: run.goal,
        tasks: [...run.tasks],
        repeats: run.repeats,
        configs: run.configs,
        baselineConfig: run.baselineConfig,
      })
      .returning({ id: evalRuns.id })).at(0);
    if (created === undefined)
      return yield* Effect.die(new Error('INSERT прогона не вернул id'));
    return created.id;
  }
});
