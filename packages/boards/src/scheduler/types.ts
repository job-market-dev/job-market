import type { PollOutcome } from '../board/types.ts';

export type PollReport = PollOutcome | { readonly status: 'skipped' };

export type SchedulerRun = {
  readonly boards: number;
  readonly fetched: number;
  readonly inserted: number;
  readonly changed: number;
  readonly closed: number;
  readonly queued: number;
  readonly failedBoards: number;
};
