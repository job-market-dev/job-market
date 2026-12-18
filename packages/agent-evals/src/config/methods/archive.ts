import { Db, evalConfigs } from '@job-market/database';
import { eq, sql } from 'drizzle-orm';
import { Effect } from 'effect';

export const archive = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('EvalConfigs.archive')(function* (name: string) {
    yield* db
      .update(evalConfigs)
      .set({ archivedAt: sql`now()` })
      .where(eq(evalConfigs.name, name));
  });
});
