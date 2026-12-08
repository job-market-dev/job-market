import { handleMineJob } from '@job-market/engine';
import { log } from '@job-market/logger';
import { handleCallback } from '@vercel/queue';
import { Result, Schema } from 'effect';

import { MineMessage } from '../../../../engine/job-queue.ts';
import { runEngine } from '../../../../engine/runtime.ts';

const routeLog = log.with({ module: 'engine', step: 'mine-route' });

export const maxDuration = 300;

const decodeMessage = Schema.decodeUnknownResult(MineMessage);

export const POST = handleCallback(
  async (message: unknown) => {
    const decoded = decodeMessage(message);
    if (Result.isFailure(decoded)) {
      routeLog.error('Mine message is invalid', {
        err: decoded.failure,
        message,
      });
      return;
    }
    const { publicationId } = decoded.success;
    const result = await runEngine(handleMineJob({ publicationId }));
    if (result instanceof Error) {
      routeLog.error('Mine job failed', { publicationId, err: result });
      throw result;
    }
  },
  { visibilityTimeoutSeconds: maxDuration + 60 },
);
