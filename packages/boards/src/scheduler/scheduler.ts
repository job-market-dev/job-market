import { Context, Effect, Layer } from 'effect';

import { Boards } from '../board/boards.ts';
import type { BoardFetch } from '../fetcher/fetcher.ts';
import { Fetcher } from '../fetcher/fetcher.ts';
import { run } from './methods/run.ts';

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
      return {
        run: yield* run,
      };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide([Boards.layer, Fetcher.layer]),
  );
}
