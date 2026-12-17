import { Context } from 'effect';
import type { Cause, Effect } from 'effect';

export class Queue extends Context.Service<
  Queue,
  {
    readonly send: (
      providerVacancyId: string,
      contentHash: string,
    ) => Effect.Effect<void, Cause.UnknownError>;
  }
>()('@job-market/boards/Queue') {}
