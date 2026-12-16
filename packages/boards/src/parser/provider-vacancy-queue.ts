import { Context } from 'effect';
import type { Cause, Effect } from 'effect';

export class ProviderVacancyQueue extends Context.Service<
  ProviderVacancyQueue,
  {
    readonly send: (
      providerVacancyId: string,
    ) => Effect.Effect<void, Cause.UnknownError>;
  }
>()('@job-market/boards/ProviderVacancyQueue') {}
