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

const processMemoMap = Layer.makeMemoMapUnsafe();

export function runtimeFor<R, E>(
  layer: Layer.Layer<R, E>,
): ManagedRuntime.ManagedRuntime<R, E | Config.ConfigError> {
  return ManagedRuntime.make(Layer.merge(layer, LoggerLayer), {
    memoMap: processMemoMap,
  });
}

function asError(cause: Cause.Cause<unknown>): Error {
  const squashed = Cause.squash(cause);
  return squashed instanceof Error
    ? squashed
    : new Error(Cause.pretty(cause), { cause: squashed });
}

const logRuntimeBuildFailure = (cause: Cause.Cause<unknown>) =>
  Effect.logError('Рантайм не собрался', cause).pipe(
    Effect.annotateLogs({ module: 'runtime' }),
  );

export async function runEffect<A, E, R>(
  runtime: ManagedRuntime.ManagedRuntime<R, unknown>,
  effect: Effect.Effect<A, E, R>,
): Promise<Error | A> {
  const contextExit = await Effect.runPromiseExit(
    runtime.contextEffect.pipe(Effect.tapCause(logRuntimeBuildFailure)),
  );
  if (Exit.isFailure(contextExit)) return asError(contextExit.cause);
  const exit = await runtime.runPromiseExit(effect);
  return Exit.isSuccess(exit) ? exit.value : asError(exit.cause);
}
