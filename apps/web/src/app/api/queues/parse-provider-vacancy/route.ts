import { Boards } from '@job-market/boards';
import { handleCallback } from '@vercel/queue';
import { Effect, Schema } from 'effect';

import { runEffect, runtimeFor } from '../../../../runtime.ts';
import { retryAfterFailure } from '../retry-after-failure.ts';

export const maxDuration = 300;

const ParseProviderVacancyMessage = Schema.Struct({
  providerVacancyId: Schema.String,
});

const queueRuntime = runtimeFor(Boards.Parser.layer);

const parseMessage = Effect.fn('parseMessage')(function* (message: unknown) {
  const { providerVacancyId } = yield* Schema.decodeUnknownEffect(
    ParseProviderVacancyMessage,
  )(message);
  const parser = yield* Boards.Parser;
  return yield* parser.parse(providerVacancyId);
});

export const POST = handleCallback(
  async (message, metadata) => {
    const report = await runEffect(queueRuntime, parseMessage(message), {
      module: 'queue-parse-provider-vacancy',
      name: 'Provider vacancy parse',
      annotations: {
        messageId: metadata.messageId,
        deliveryCount: metadata.deliveryCount,
      },
      summary: (outcome) => ({ outcome }),
    });
    if (report instanceof Error) throw report;
  },
  { retry: retryAfterFailure },
);
