import { Db } from '@job-market/database';
import {
  Cause,
  Config,
  Effect,
  Exit,
  Layer,
  Logger,
  ManagedRuntime,
  References,
} from 'effect';

const isProduction = Config.String('NODE_ENV').pipe(
  Config.map((nodeEnv) => nodeEnv === 'production'),
  Config.withDefault(false),
);

const LoggerLayer = Layer.mergeAll(
  Logger.layer([
    Effect.map(isProduction, (production) =>
      production ? Logger.consoleJson : Logger.consolePretty(),
    ),
  ]),
  Layer.effect(
    References.MinimumLogLevel,
    Config.LogLevel('LOG_LEVEL').pipe(Config.withDefault('Info')),
  ),
);

const dataRuntime = ManagedRuntime.make(Layer.mergeAll(Db.layer, LoggerLayer));

function asError(cause: Cause.Cause<unknown>): Error {
  const squashed = Cause.squash(cause);
  return squashed instanceof Error
    ? squashed
    : new Error(Cause.pretty(cause), { cause: squashed });
}

const logRuntimeBuildFailure = (cause: Cause.Cause<unknown>) =>
  Effect.logError('Рантайм данных не собрался', cause).pipe(
    Effect.annotateLogs({ module: 'runtime' }),
  );

export async function runQuery<A, E>(
  effect: Effect.Effect<A, E, Db>,
): Promise<Error | A> {
  const contextExit = await Effect.runPromiseExit(
    dataRuntime.contextEffect.pipe(Effect.tapCause(logRuntimeBuildFailure)),
  );
  if (Exit.isFailure(contextExit)) return asError(contextExit.cause);
  const exit = await dataRuntime.runPromiseExit(effect);
  return Exit.isSuccess(exit) ? exit.value : asError(exit.cause);
}
