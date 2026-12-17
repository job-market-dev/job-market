import { Db, evalConfigs } from '@job-market/database';
import { eq } from 'drizzle-orm';
import { Effect } from 'effect';

import { storedConfigOf } from '../internal/stored-config.ts';

export const get = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('EvalConfigs.get')(function* (name: string) {
    const row = (yield* db
      .select()
      .from(evalConfigs)
      .where(eq(evalConfigs.name, name))).at(0);
    return row === undefined ? undefined : yield* storedConfigOf(row);
  });
});
