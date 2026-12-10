import { PinoLoggerLayer } from '@job-market/logger';
import { Cause, Exit, Layer, ManagedRuntime } from 'effect';
import type { Effect } from 'effect';

export function runtimeFor<R, E>(
  layer: Layer.Layer<R, E>,
): ManagedRuntime.ManagedRuntime<R, E> {
  return ManagedRuntime.make(Layer.merge(layer, PinoLoggerLayer));
}

function asError(cause: Cause.Cause<unknown>): Error {
  const squashed = Cause.squash(cause);
  return squashed instanceof Error
    ? squashed
    : new Error(Cause.pretty(cause), { cause: squashed });
}

export async function runEffect<A, E, R>(
  runtime: ManagedRuntime.ManagedRuntime<R, unknown>,
  effect: Effect.Effect<A, E, R>,
): Promise<Error | A> {
  const exit = await runtime.runPromiseExit(effect);
  return Exit.isSuccess(exit) ? exit.value : asError(exit.cause);
}
