import { Boards } from '@job-market/boards';
import { handleCallback } from '@vercel/queue';
import { Effect, Schema } from 'effect';

import { runEffect, runtimeFor } from '../../../../runtime.ts';

export const maxDuration = 300;

const ParseProviderVacancyMessage = Schema.Struct({
  providerVacancyId: Schema.String,
});

// Повтор после сбоя: 1, 2, 4, 8, 16 минут, после шестой попытки сообщение
// снимается. Вакансия остаётся «ждёт разбора», и следующий опрос доски
// снова отправит её в очередь, поэтому постоянная ошибка не крутится вечно.
const MAX_DELIVERIES = 6;
const FIRST_RETRY_SECONDS = 60;

function retryAfterFailure(
  _error: unknown,
  { deliveryCount }: { readonly deliveryCount: number },
) {
  if (deliveryCount >= MAX_DELIVERIES) return { acknowledge: true } as const;
  return { afterSeconds: FIRST_RETRY_SECONDS * 2 ** (deliveryCount - 1) };
}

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
