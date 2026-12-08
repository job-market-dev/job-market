import { fileURLToPath } from 'node:url';

import { PgClient } from '@effect/sql-pg';
import * as PgDrizzle from 'drizzle-orm/effect-postgres';
import { migrate } from 'drizzle-orm/effect-postgres/migrator';
import { Effect } from 'effect';
import type { Redacted } from 'effect';

export const MIGRATIONS_FOLDER = fileURLToPath(
  new URL('../migrations', import.meta.url),
);

export const migrateDatabase = Effect.fn('migrateDatabase')(
  function* (_url: Redacted.Redacted) {
    const db = yield* PgDrizzle.makeWithDefaults();
    yield* migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  },
  (effect, url) => Effect.provide(effect, PgClient.layer({ url })),
);
