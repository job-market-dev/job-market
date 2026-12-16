import type { Board } from '@job-market/database';
import { Cause, Clock, Context, Effect, Layer } from 'effect';

import { Boards } from '../board/boards.ts';
import { Fetcher } from '../fetcher/fetcher.ts';
import type { BoardFetch } from '../fetcher/fetcher.ts';

const BOARDS_PER_RUN = 5;
const POLL_CONCURRENCY = 5;

export type BoardPoll = BoardFetch & {
  readonly boardId: string;
  readonly provider: string;
  readonly url: string;
  readonly durationMs: number;
};

export type SchedulerRun = {
  readonly boards: number;
  readonly fetched: number;
  readonly inserted: number;
  readonly changed: number;
  readonly closed: number;
  readonly queued: number;
  readonly failedBoards: number;
  readonly polls: readonly BoardPoll[];
};

export class Scheduler extends Context.Service<Scheduler>()(
  '@job-market/boards/Scheduler',
  {
    make: Effect.gen(function* () {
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

      const pollOrLogFailure = Effect.fn('Scheduler.pollOrLogFailure')(
        function* (board: Board) {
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
        },
      );

      const run = Effect.fn('Scheduler.run')(function* () {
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
          inserted: polls.reduce(
            (sum, boardPoll) => sum + boardPoll.inserted,
            0,
          ),
          changed: polls.reduce((sum, boardPoll) => sum + boardPoll.changed, 0),
          closed: polls.reduce((sum, boardPoll) => sum + boardPoll.closed, 0),
          queued: polls.reduce((sum, boardPoll) => sum + boardPoll.queued, 0),
          failedBoards: outcomes.length - polls.length,
          polls,
        };
        return summary;
      });

      return { run };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide([Boards.layer, Fetcher.layer]),
  );
}
