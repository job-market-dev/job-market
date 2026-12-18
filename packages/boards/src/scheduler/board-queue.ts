import { Context } from 'effect';
import type { Cause, Effect } from 'effect';

export class BoardQueue extends Context.Service<
  BoardQueue,
  {
    readonly send: (
      boardId: string,
      dueAt: Date,
    ) => Effect.Effect<void, Cause.UnknownError>;
  }
>()('@job-market/boards/BoardQueue') {}
