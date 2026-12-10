import { BoardPipeline } from '@job-market/api-boards';
import { Db } from '@job-market/database';
import { PinoLoggerLayer } from '@job-market/logger';
import { Cause, Exit, Layer, ManagedRuntime } from 'effect';
import type { Effect } from 'effect';

type AppServices = Db | BoardPipeline;

const dataRuntime = ManagedRuntime.make(
  Layer.mergeAll(
    Db.layer,
    BoardPipeline.layer.pipe(Layer.provide(Db.layer)),
    PinoLoggerLayer,
  ),
);

function asError(cause: Cause.Cause<unknown>): Error {
  const squashed = Cause.squash(cause);
  return squashed instanceof Error
    ? squashed
    : new Error(Cause.pretty(cause), { cause: squashed });
}

export async function runQuery<A, E>(
  effect: Effect.Effect<A, E, AppServices>,
): Promise<Error | A> {
  const exit = await dataRuntime.runPromiseExit(effect);
  return Exit.isSuccess(exit) ? exit.value : asError(exit.cause);
}
