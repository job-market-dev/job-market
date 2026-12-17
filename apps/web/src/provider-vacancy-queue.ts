import { Boards } from '@job-market/boards';
import { send } from '@vercel/queue';
import { Effect, Layer } from 'effect';

const PARSE_PROVIDER_VACANCY_TOPIC = 'parse-provider-vacancy';

export const providerVacancyQueueLayer = Layer.succeed(
  Boards.Queue,
  Boards.Queue.of({
    send: Effect.fn('Queue.send')(function* (
      providerVacancyId: string,
      contentHash: string,
    ) {
      yield* Effect.tryPromise(() =>
        send(
          PARSE_PROVIDER_VACANCY_TOPIC,
          { providerVacancyId },
          { idempotencyKey: `${providerVacancyId}:${contentHash}` },
        ),
      );
    }),
  }),
);
