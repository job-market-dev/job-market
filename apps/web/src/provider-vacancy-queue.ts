import { Boards } from '@job-market/boards';
import { Layer } from 'effect';

import { sendToQueue } from './vercel-queue.ts';

const PARSE_PROVIDER_VACANCY_TOPIC = 'parse-provider-vacancy';

export const providerVacancyQueueLayer = Layer.succeed(
  Boards.Queue,
  Boards.Queue.of({
    send: (providerVacancyId, contentHash) =>
      sendToQueue(
        PARSE_PROVIDER_VACANCY_TOPIC,
        { providerVacancyId },
        `${providerVacancyId}:${contentHash}`,
      ),
  }),
);
