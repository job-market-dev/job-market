import { Db, evalConfigs } from '@job-market/database';
import { asc, isNull } from 'drizzle-orm';
import { Effect } from 'effect';

import { storedConfigOf } from '../internal/stored-config.ts';

export const list = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('EvalConfigs.list')(function* () {
    const rows = yield* db
      .select()
      .from(evalConfigs)
      .where(isNull(evalConfigs.archivedAt))
      .orderBy(asc(evalConfigs.name));
    return yield* Effect.forEach(rows, storedConfigOf, {
      concurrency: 'unbounded',
    });
  });
});
