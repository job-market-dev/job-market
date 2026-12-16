import assert from 'node:assert/strict';

import { PgClient } from '@effect/sql-pg';
import { Db } from '@job-market/database';
import { Config, Effect, Layer, Redacted } from 'effect';

const ROLLED_BACK = Symbol('rolled back');

function dbOn(
  client: Layer.Layer<PgClient.PgClient, unknown>,
): Layer.Layer<Db, unknown> {
  return Db.layerWithoutDependencies.pipe(Layer.provide(client));
}

export function runOnTestDb<A, E>(effect: Effect.Effect<A, E, Db>): Promise<A> {
  return Effect.runPromise(effect.pipe(Effect.provide(Db.layer)));
}

export function runOnUnreachableDb<A, E>(
  effect: Effect.Effect<A, E, Db>,
): Promise<A> {
  const unreachable = PgClient.layer({
    url: Redacted.make('postgres://geo_test@127.0.0.1:1/geo_test'),
  });
  return Effect.runPromise(effect.pipe(Effect.provide(dbOn(unreachable))));
}

export async function runCountingQueries<A, E>(
  effect: Effect.Effect<A, E, Db>,
): Promise<{ readonly value: A; readonly queries: number }> {
  let queries = 0;
  const counting = PgClient.layerConfig({
    url: Config.Redacted('DATABASE_URL'),
    onAcquire: Config.succeed(
      Effect.sync(() => {
        queries += 1;
      }),
    ),
  });
  const value = await Effect.runPromise(
    effect.pipe(Effect.provide(dbOn(counting))),
  );
  return { value, queries };
}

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
