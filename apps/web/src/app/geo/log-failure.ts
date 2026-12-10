import { Effect } from 'effect';

export function logFailure(
  message: string,
  annotations: Readonly<Record<string, unknown>>,
) {
  return <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
    effect.pipe(
      Effect.tapCause((cause) => Effect.logError(message, cause)),
      Effect.annotateLogs({ module: 'geo-admin', ...annotations }),
    );
}
