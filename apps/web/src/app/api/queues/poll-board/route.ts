import { Boards } from '@job-market/boards';
import { handleCallback } from '@vercel/queue';
import { Effect, Schema } from 'effect';

import { runEffect, runtimeFor } from '../../../../runtime.ts';
import { schedulerLayer } from '../../../../scheduler-layer.ts';
import { retryAfterFailure } from '../retry-after-failure.ts';

export const maxDuration = 300;

const PollBoardMessage = Schema.Struct({
  boardId: Schema.String,
});

const queueRuntime = runtimeFor(schedulerLayer);

const pollMessage = Effect.fn('pollMessage')(function* (message: unknown) {
  const { boardId } =
    yield* Schema.decodeUnknownEffect(PollBoardMessage)(message);
  const scheduler = yield* Boards.Scheduler;
  return yield* scheduler.poll(boardId);
});

export const POST = handleCallback(
  async (message, metadata) => {
    const report = await runEffect(queueRuntime, pollMessage(message), {
      module: 'queue-poll-board',
      name: 'Board poll',
      annotations: {
        messageId: metadata.messageId,
        deliveryCount: metadata.deliveryCount,
      },
      summary: (outcome) => ({ ...outcome }),
    });
    if (report instanceof Error) throw report;
  },
  { retry: retryAfterFailure },
);
