import { Db } from '@job-market/database';
import { Effect } from 'effect';

import { runOnTestDb } from '../src/db.test-utils.ts';
import type { Transaction } from '../src/db.test-utils.ts';
import { STATEMENT_BREAKPOINT } from './sql.ts';

export { inRolledBackTransaction } from '../src/db.test-utils.ts';
export type { Transaction } from '../src/db.test-utils.ts';

export function readOnTestDb<A, E>(
  query: (db: Db['Service']) => Effect.Effect<A, E>,
): Promise<A> {
  return runOnTestDb(Db.use(query));
}

export function runMigration(tx: Transaction, migration: string) {
  return Effect.forEach(
    migration.split(STATEMENT_BREAKPOINT),
    (statement) => tx.execute(statement),
    { concurrency: 1, discard: true },
  );
}
