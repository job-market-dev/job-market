import type { Board } from '@job-market/database';
import { Cause, Clock, Effect } from 'effect';

import { Boards } from '../../board/boards.ts';
import { Fetcher } from '../../fetcher/fetcher.ts';
import type { BoardPoll, SchedulerRun } from '../scheduler.ts';

const BOARDS_PER_RUN = 5;
const POLL_CONCURRENCY = 5;

export const run = Effect.gen(function* () {
  const boards = yield* Boards;
  const fetcher = yield* Fetcher;

  const poll = Effect.fn('Scheduler.poll')(function* (board: Board) {
    const startedAt = yield* Clock.currentTimeMillis;
    const fetch = yield* fetcher.run(board);
    const boardPoll: BoardPoll = {
      boardId: board.id,
      provider: board.provider,
      url: board.url,
      ...fetch,
      durationMs: (yield* Clock.currentTimeMillis) - startedAt,
    };
    yield* Effect.logInfo('API board polled').pipe(
      Effect.annotateLogs(boardPoll),
    );
    return boardPoll;
  });

  const pollOrLogFailure = Effect.fn('Scheduler.pollOrLogFailure')(function* (
    board: Board,
  ) {
    return yield* poll(board).pipe(
      Effect.catch((error) =>
        Effect.logError('API board poll failed', Cause.fail(error)),
      ),
      Effect.annotateLogs({
        boardId: board.id,
        provider: board.provider,
        url: board.url,
      }),
    );
  });

  return Effect.fn('Scheduler.run')(function* () {
    const due = yield* boards.claimDue(BOARDS_PER_RUN);
    const outcomes = yield* Effect.forEach(due, pollOrLogFailure, {
      concurrency: POLL_CONCURRENCY,
    });
    const polls = outcomes.filter(
      (boardPoll): boardPoll is BoardPoll => boardPoll !== undefined,
    );
    const summary: SchedulerRun = {
      boards: polls.length,
      fetched: polls.reduce((sum, boardPoll) => sum + boardPoll.fetched, 0),
      inserted: polls.reduce((sum, boardPoll) => sum + boardPoll.inserted, 0),
      changed: polls.reduce((sum, boardPoll) => sum + boardPoll.changed, 0),
      closed: polls.reduce((sum, boardPoll) => sum + boardPoll.closed, 0),
      queued: polls.reduce((sum, boardPoll) => sum + boardPoll.queued, 0),
      failedBoards: outcomes.length - polls.length,
      polls,
    };
    return summary;
  });
});
