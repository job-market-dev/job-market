import type { BoardFetch } from '../fetcher/types.ts';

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
