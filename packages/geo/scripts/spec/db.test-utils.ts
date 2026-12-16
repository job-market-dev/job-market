import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

import { Db } from '@job-market/database';
import { MIGRATIONS_FOLDER } from '@job-market/database/migrate';
import { Effect } from 'effect';

import { runOnTestDb } from '../../src/spec/db.test-utils.ts';
import { STATEMENT_BREAKPOINT } from '../sql.ts';

export { runInRolledBackTransaction } from '../../src/spec/db.test-utils.ts';

export function readOnTestDb<A, E>(
  query: (db: Db['Service']) => Effect.Effect<A, E>,
): Promise<A> {
  return runOnTestDb(Db.use(query));
}

export const runMigration = Effect.fn('runMigration')(function* (
  migration: string,
) {
  const db = yield* Db;
  yield* Effect.forEach(
    migration.split(STATEMENT_BREAKPOINT),
    (statement) => db.execute(statement),
    { concurrency: 1, discard: true },
  );
});

export function geonamesMigration(): string {
  const folders = readdirSync(MIGRATIONS_FOLDER).filter((folder) =>
    folder.endsWith('_geo_geonames'),
  );
  const last = folders.toSorted((a, b) => a.localeCompare(b)).at(-1);
  assert.ok(last !== undefined, 'no geo_geonames migration');
  return readFileSync(`${MIGRATIONS_FOLDER}/${last}/migration.sql`, 'utf8');
}
