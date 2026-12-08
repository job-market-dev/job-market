import { PgClient } from '@effect/sql-pg';
import * as PgDrizzle from 'drizzle-orm/effect-postgres';
import { Config, Context, Layer } from 'effect';
import type { Effect } from 'effect';

import { relations } from './relations.ts';

const makeDatabase = PgDrizzle.makeWithDefaults({ relations });

export class Db extends Context.Service<
  Db,
  Effect.Success<typeof makeDatabase>
>()('@job-market/db/Db') {
  static readonly layerWithoutDependencies = Layer.effect(this, makeDatabase);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide(
      PgClient.layerConfig({ url: Config.Redacted('DATABASE_URL') }),
    ),
  );
}
