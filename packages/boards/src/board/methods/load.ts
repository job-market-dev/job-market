import { Db, boards } from '@job-market/database';
import { eq } from 'drizzle-orm';
import { Effect } from 'effect';

export const load = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('Boards.load')(function* (boardId: string) {
    const [board] = yield* db
      .select()
      .from(boards)
      .where(eq(boards.id, boardId));
    return board;
  });
});
