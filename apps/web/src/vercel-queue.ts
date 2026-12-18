import { send } from '@vercel/queue';
import { Config, Effect } from 'effect';

const deploymentId = Config.String('VERCEL_DEPLOYMENT_ID').pipe(
  Config.withDefault('local'),
);

export const sendToQueue = Effect.fn('sendToQueue')(function* (
  topic: string,
  message: Readonly<Record<string, string>>,
  key: string,
) {
  const deployment = yield* deploymentId.pipe(Effect.orDie);
  yield* Effect.tryPromise(() =>
    send(topic, message, { idempotencyKey: `${deployment}:${key}` }),
  );
});
