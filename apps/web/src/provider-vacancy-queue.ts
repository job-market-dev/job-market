import { ProviderVacancyQueue } from '@job-market/boards';
import { send } from '@vercel/queue';
import { Effect, Layer } from 'effect';

const PARSE_PROVIDER_VACANCY_TOPIC = 'parse-provider-vacancy';

export const providerVacancyQueueLayer = Layer.succeed(
  ProviderVacancyQueue,
  ProviderVacancyQueue.of({
    send: Effect.fn('ProviderVacancyQueue.send')(function* (
      providerVacancyId: string,
    ) {
      yield* Effect.tryPromise(() =>
        send(
          PARSE_PROVIDER_VACANCY_TOPIC,
          { providerVacancyId },
          { idempotencyKey: providerVacancyId },
        ),
      );
    }),
  }),
);
