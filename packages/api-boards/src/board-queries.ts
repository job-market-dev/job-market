import { Db, boards } from '@job-market/database';
import { eq } from 'drizzle-orm';
import { Effect } from 'effect';

export const makeBoardQueries = Effect.gen(function* () {
  const db = yield* Db;

  const listEnabled = Effect.fn('BoardQueries.listEnabled')(function* () {
    return yield* db
      .select({ id: boards.id, provider: boards.provider, url: boards.url })
      .from(boards)
      .where(eq(boards.enabled, true))
      .orderBy(boards.createdAt, boards.id);
  });

  return { listEnabled };
});
