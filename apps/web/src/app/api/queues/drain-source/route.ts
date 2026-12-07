import { handleDrainSourceJob } from '@job-market/engine';
import { log } from '@job-market/logger';
import { handleCallback } from '@vercel/queue';
import { Clock, Effect, Result, Schema } from 'effect';

import { DrainSourceMessage } from '../../../../engine/job-queue.ts';
import { runEngine } from '../../../../engine/runtime.ts';

const routeLog = log.with({ module: 'engine', step: 'drain-source-route' });

export const maxDuration = 300;

const DRAIN_BUDGET_MS = 120_000;

const decodeMessage = Schema.decodeUnknownResult(DrainSourceMessage);

const drainWithinBudget = Effect.fn('drainWithinBudget')(function* (
  sourceId: string,
) {
  const now = yield* Clock.currentTimeMillis;
  return yield* handleDrainSourceJob({
    sourceId,
    deadline: now + DRAIN_BUDGET_MS,
  });
});

export const POST = handleCallback(
  async (message: unknown) => {
    const decoded = decodeMessage(message);
    if (Result.isFailure(decoded)) {
      routeLog.error('Drain source message is invalid', {
        err: decoded.failure,
        message,
      });
      return;
    }
    const { sourceId } = decoded.success;
    const result = await runEngine(drainWithinBudget(sourceId));
    if (result instanceof Error) {
      routeLog.error('Drain source job failed', { sourceId, err: result });
      throw result;
    }
  },
  { visibilityTimeoutSeconds: maxDuration + 60 },
);
