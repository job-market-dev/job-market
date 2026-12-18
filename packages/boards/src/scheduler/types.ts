import type { PollOutcome } from '../board/types.ts';

export type PollReport = PollOutcome | { readonly status: 'skipped' };

export type SchedulerRun = {
  readonly queued: number;
};
