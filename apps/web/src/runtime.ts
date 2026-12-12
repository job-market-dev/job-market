import {
  Cause,
  Clock,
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

export type RunLog<A> = {
  readonly module: string;
  readonly name: string;
  readonly annotations?: Readonly<Record<string, unknown>>;
  readonly summary?: (value: A) => Readonly<Record<string, unknown>>;
};

const withRunLog = Effect.fn('withRunLog')(function* <A, E, R>(
  effect: Effect.Effect<A, E, R>,
  { name, summary }: RunLog<A>,
) {
  const startedAt = yield* Clock.currentTimeMillis;
  const exit = yield* Effect.exit(effect);
  const durationMs = (yield* Clock.currentTimeMillis) - startedAt;
  if (Exit.isFailure(exit)) {
    yield* Effect.logError(`${name} failed`, exit.cause).pipe(
      Effect.annotateLogs({ status: 'failed', durationMs }),
    );
    return yield* exit;
  }
  if (summary !== undefined) {
    yield* Effect.logInfo(`${name} finished`).pipe(
      Effect.annotateLogs({ status: 'ok', durationMs, ...summary(exit.value) }),
    );
  }
  return exit.value;
});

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
  log: RunLog<A>,
): Promise<Error | A> {
  const contextExit = await Effect.runPromiseExit(
    runtime.contextEffect.pipe(Effect.tapCause(logRuntimeBuildFailure)),
  );
  if (Exit.isFailure(contextExit)) return asError(contextExit.cause);
  const exit = await runtime.runPromiseExit(
    withRunLog(effect, log).pipe(
      Effect.annotateLogs({ module: log.module, ...log.annotations }),
    ),
  );
  return Exit.isSuccess(exit) ? exit.value : asError(exit.cause);
}
