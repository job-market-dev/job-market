import type { Board, NewBoard } from '@job-market/database';

import type { PollOutcome } from '../types.ts';

const FIRST_FAILURE_PAUSE_MINUTES = 30;
const MAX_FAILURE_PAUSE_MINUTES = 24 * 60;

function failurePauseMinutes(consecutiveFailures: number): number {
  return Math.min(
    FIRST_FAILURE_PAUSE_MINUTES * 2 ** (consecutiveFailures - 1),
    MAX_FAILURE_PAUSE_MINUTES,
  );
}

function minutesAfter(time: Date, minutes: number): Date {
  return new Date(time.getTime() + minutes * 60 * 1000);
}

export function boardScheduleAfter(
  board: Pick<Board, 'intervalMinutes' | 'consecutiveFailures'>,
  finishedAt: Date,
  outcome: PollOutcome,
): Partial<NewBoard> {
  if (outcome.status === 'ok')
    return {
      consecutiveFailures: 0,
      lastError: null,
      lastFetchedAt: finishedAt,
      lastSuccessAt: finishedAt,
      nextRunAt: minutesAfter(finishedAt, board.intervalMinutes),
    };
  const consecutiveFailures = board.consecutiveFailures + 1;
  return {
    consecutiveFailures,
    lastError: outcome.error,
    lastFetchedAt: finishedAt,
    nextRunAt: minutesAfter(
      finishedAt,
      failurePauseMinutes(consecutiveFailures),
    ),
  };
}
