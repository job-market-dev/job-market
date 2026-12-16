import assert from 'node:assert/strict';

import { PgClient } from '@effect/sql-pg';
import { Db } from '@job-market/database';
import { Config, Effect, Layer } from 'effect';

const ROLLED_BACK = Symbol('rolled back');

const testDb = Db.layerWithoutDependencies.pipe(
  Layer.provideMerge(
    PgClient.layerConfig({ url: Config.Redacted('DATABASE_URL') }),
  ),
);

export function runInRolledBackTransaction<A, E>(
  body: Effect.Effect<A, E, Db>,
): Promise<void> {
  return Effect.runPromise(
    Effect.gen(function* () {
      const sql = yield* PgClient.PgClient;
      const outcome = yield* sql
        .withTransaction(body.pipe(Effect.andThen(Effect.fail(ROLLED_BACK))))
        .pipe(Effect.flip);
      assert.equal(outcome, ROLLED_BACK);
    }).pipe(Effect.provide(testDb)),
  );
}
