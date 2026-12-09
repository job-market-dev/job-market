import { PgClient } from '@effect/sql-pg';
import * as PgDrizzle from 'drizzle-orm/effect-postgres';
import { Config, Context, Layer } from 'effect';
import type { Effect } from 'effect';

const makeDatabase = PgDrizzle.makeWithDefaults();

export class Db extends Context.Service<
  Db,
  Effect.Success<typeof makeDatabase>
>()('@job-market/database/Db') {
  static readonly layerWithoutDependencies = Layer.effect(this, makeDatabase);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide(
      PgClient.layerConfig({ url: Config.Redacted('DATABASE_URL') }),
    ),
  );
}
