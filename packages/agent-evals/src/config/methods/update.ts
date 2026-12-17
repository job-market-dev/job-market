import { Db, evalConfigs } from '@job-market/database';
import { eq } from 'drizzle-orm';
import { Effect } from 'effect';

import type { EvalConfigInput } from '../schemas.ts';

export const update = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('EvalConfigs.update')(function* (input: EvalConfigInput) {
    const updated = yield* db
      .update(evalConfigs)
      .set({
        description: input.description,
        settings: input.settings,
        archivedAt: null,
      })
      .where(eq(evalConfigs.name, input.name))
      .returning({ name: evalConfigs.name });
    return updated.length > 0;
  });
});
