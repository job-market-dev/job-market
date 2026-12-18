import { Db, evalConfigs } from '@job-market/database';
import { Effect } from 'effect';

import { ConfigNameTaken } from '../errors.ts';
import type { EvalConfigInput } from '../schemas.ts';

export const create = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('EvalConfigs.create')(function* (input: EvalConfigInput) {
    const inserted = yield* db
      .insert(evalConfigs)
      .values({
        name: input.name,
        description: input.description,
        basedOn: input.basedOn,
        settings: input.settings,
      })
      .onConflictDoNothing()
      .returning({ name: evalConfigs.name });
    if (inserted.length === 0)
      return yield* new ConfigNameTaken({ name: input.name });
  });
});
