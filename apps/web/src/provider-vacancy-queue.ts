import { Boards } from '@job-market/boards';
import { send } from '@vercel/queue';
import { Config, Effect, Layer } from 'effect';

const PARSE_PROVIDER_VACANCY_TOPIC = 'parse-provider-vacancy';

const deploymentId = Config.String('VERCEL_DEPLOYMENT_ID').pipe(
  Config.withDefault('local'),
);

export const providerVacancyQueueLayer = Layer.succeed(
  Boards.Queue,
  Boards.Queue.of({
    send: Effect.fn('Queue.send')(function* (
      providerVacancyId: string,
      contentHash: string,
    ) {
      const deployment = yield* deploymentId.pipe(Effect.orDie);
      yield* Effect.tryPromise(() =>
        send(
          PARSE_PROVIDER_VACANCY_TOPIC,
          { providerVacancyId },
          {
            idempotencyKey: `${deployment}:${providerVacancyId}:${contentHash}`,
          },
        ),
      );
    }),
  }),
);
