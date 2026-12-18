import { Effect } from 'effect';

import { Boards } from '../../board/boards.ts';
import { BoardQueue } from '../board-queue.ts';
import type { SchedulerRun } from '../types.ts';

const BOARDS_PER_RUN = 50;
const SEND_CONCURRENCY = 10;

export const run = Effect.gen(function* () {
  const boards = yield* Boards;
  const boardQueue = yield* BoardQueue;

  return Effect.fn('Scheduler.run')(function* () {
    const due = yield* boards.claimDue(BOARDS_PER_RUN);
    yield* Effect.forEach(
      due,
      (board) => boardQueue.send(board.id, board.nextRunAt),
      { concurrency: SEND_CONCURRENCY, discard: true },
    );
    return { queued: due.length } satisfies SchedulerRun;
  });
});
