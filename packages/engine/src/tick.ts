import { Connectors } from '@job-market/connectors';
import { Clock, Effect, Result } from 'effect';

import { TickEnqueueError } from './errors/index.ts';
import { BATCH_SIZE, DrainSourceQueue } from './queues.ts';
import type { DrainSourceJob } from './queues.ts';
import { spreadDelay } from './schedule.ts';
import { claimDueSources, releaseSources } from './sources.ts';

function drainJob(sourceId: string, now: Date): DrainSourceJob {
  return {
    sourceId,
    delaySeconds: spreadDelay(sourceId),
    idempotencyKey: `${sourceId}:${now.toISOString()}`,
  };
}

export const tick = Effect.fn('tick')(
  function* () {
    const connectors = yield* Connectors;
    const queue = yield* DrainSourceQueue;
    const now = new Date(yield* Clock.currentTimeMillis);
    const claimed = yield* claimDueSources({
      now,
      connectorIds: connectors.ids,
    });

    let enqueued = 0;
    for (let start = 0; start < claimed.length; start += BATCH_SIZE) {
      const batch = claimed.slice(start, start + BATCH_SIZE);
      const sent = yield* Effect.result(
        queue.enqueue(batch.map(({ id }) => drainJob(id, now))),
      );
      if (Result.isFailure(sent)) {
        const released = yield* Effect.result(
          releaseSources(claimed.slice(start)),
        );
        return yield* new TickEnqueueError({
          due: claimed.length,
          enqueued,
          cause: sent.failure,
          ...(Result.isFailure(released)
            ? { releaseFailure: released.failure }
            : {}),
        });
      }
      enqueued += batch.length;
    }

    const result = { due: claimed.length, enqueued };
    yield* Effect.logInfo('Tick finished', result);
    return result;
  },
  Effect.annotateLogs({ module: 'engine' }),
);
