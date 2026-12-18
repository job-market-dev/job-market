import { Boards } from '@job-market/boards';
import { Layer } from 'effect';

import { boardQueueLayer } from './board-queue.ts';
import { providerVacancyQueueLayer } from './provider-vacancy-queue.ts';

export const schedulerLayer = Boards.Scheduler.layer.pipe(
  Layer.provide([providerVacancyQueueLayer, boardQueueLayer]),
);
