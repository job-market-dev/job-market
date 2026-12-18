import { Cause, Effect } from 'effect';

import { Boards } from '../../board/boards.ts';
import type { PollOutcome } from '../../board/types.ts';
import type { PollReport, SchedulerRun } from '../types.ts';

const BOARDS_PER_RUN = 5;
const POLL_CONCURRENCY = 5;

type OkPoll = Extract<PollOutcome, { readonly status: 'ok' }>;

export function run<E>(
  poll: (boardId: string) => Effect.Effect<PollReport, E>,
) {
  return Effect.gen(function* () {
    const boards = yield* Boards;

    const pollOrLogFailure = Effect.fn('Scheduler.pollOrLogFailure')(function* (
      boardId: string,
    ) {
      return yield* poll(boardId).pipe(
        Effect.catch((error) =>
          Effect.logError('API board poll failed', Cause.fail(error)).pipe(
            Effect.as<PollReport>({ status: 'failed', error: String(error) }),
          ),
        ),
        Effect.annotateLogs({ boardId }),
      );
    });

    return Effect.fn('Scheduler.run')(function* () {
      const due = yield* boards.claimDue(BOARDS_PER_RUN);
      const reports = yield* Effect.forEach(
        due,
        (board) => pollOrLogFailure(board.id),
        { concurrency: POLL_CONCURRENCY },
      );
      const polls = reports.filter(
        (report): report is OkPoll => report.status === 'ok',
      );
      const summary: SchedulerRun = {
        boards: polls.length,
        fetched: polls.reduce((sum, report) => sum + report.fetched, 0),
        inserted: polls.reduce((sum, report) => sum + report.inserted, 0),
        changed: polls.reduce((sum, report) => sum + report.changed, 0),
        closed: polls.reduce((sum, report) => sum + report.closed, 0),
        queued: polls.reduce((sum, report) => sum + report.queued, 0),
        failedBoards: reports.filter((report) => report.status === 'failed')
          .length,
      };
      return summary;
    });
  });
}
