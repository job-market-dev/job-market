import { Db, boardPolls, boards } from '@job-market/database';
import type { Board } from '@job-market/database';
import { eq, sql } from 'drizzle-orm';
import { DateTime, Effect } from 'effect';

import { boardScheduleAfter } from '../internal/poll-outcome.ts';
import type { PollOutcome } from '../types.ts';

export const recordPoll = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('Boards.recordPoll')(function* (
    board: Board,
    startedAt: Date,
    outcome: PollOutcome,
  ) {
    const finishedAt = DateTime.toDate(yield* DateTime.now);
    yield* db
      .insert(boardPolls)
      .values({ boardId: board.id, startedAt, finishedAt, ...outcome });
    yield* db
      .update(boards)
      .set({
        ...boardScheduleAfter(board, finishedAt, outcome),
        updatedAt: sql`now()`,
      })
      .where(eq(boards.id, board.id));
  });
});
