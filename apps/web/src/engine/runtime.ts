import { Connectors } from '@job-market/connectors';
import { Db } from '@job-market/db';
import type { DrainSourceQueue, MineQueue } from '@job-market/engine';
import { PinoLoggerLayer } from '@job-market/logger';
import { Exit, Layer, ManagedRuntime } from 'effect';
import type { Effect } from 'effect';

import { asError, memoMap } from '../runtime.ts';
import { VercelQueuesLive } from './job-queue.ts';

const EngineLive = Layer.mergeAll(Connectors.layer, VercelQueuesLive).pipe(
  Layer.provideMerge(Db.layer),
  Layer.provideMerge(PinoLoggerLayer),
);

const engineRuntime = ManagedRuntime.make(EngineLive, { memoMap });

type EngineServices = Connectors | Db | DrainSourceQueue | MineQueue;

export async function runEngine<A, E>(
  effect: Effect.Effect<A, E, EngineServices>,
): Promise<Error | A> {
  const exit = await engineRuntime.runPromiseExit(effect);
  return Exit.isSuccess(exit) ? exit.value : asError(exit.cause);
}
