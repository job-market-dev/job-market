import { Cause, DateTime, Effect } from 'effect';

import { Boards } from '../../board/boards.ts';
import type { PollOutcome } from '../../board/types.ts';
import { Fetcher } from '../../fetcher/fetcher.ts';
import type { PollReport } from '../types.ts';

export const poll = Effect.gen(function* () {
  const boards = yield* Boards;
  const fetcher = yield* Fetcher;

  return Effect.fn('Scheduler.poll')(function* (boardId: string) {
    const board = yield* boards.load(boardId);
    if (board === undefined || !board.enabled)
      return { status: 'skipped' } satisfies PollReport;

    const startedAt = DateTime.toDate(yield* DateTime.now);
    const outcome = yield* fetcher.run(board).pipe(
      Effect.map((fetch): PollOutcome => ({ status: 'ok', ...fetch })),
      Effect.catchTags({
        BoardFetchError: (error) => failed(error),
        EffectDrizzleQueryError: (error) => failed(error),
        SqlError: (error) => failed(error),
      }),
      Effect.annotateLogs({
        boardId: board.id,
        provider: board.provider,
        url: board.url,
      }),
    );
    yield* boards.recordPoll(board, startedAt, outcome);
    return outcome;
  });
});

const failed = Effect.fn('Scheduler.failed')(function* (error: {
  readonly cause: unknown;
}) {
  yield* Effect.logError('API board poll failed', Cause.fail(error));
  return { status: 'failed', error: String(error.cause) } satisfies PollOutcome;
});
