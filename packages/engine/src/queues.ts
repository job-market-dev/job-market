// oxlint-disable max-classes-per-file -- очереди опроса и разбора — сервисы одного вида и живут в одном модуле
import { Context } from 'effect';
import type { Effect } from 'effect';

import type { EnqueueError } from './errors/index.ts';

export const BATCH_SIZE = 100;

export type DrainSourceJob = {
  readonly sourceId: string;
  readonly delaySeconds: number;
  readonly idempotencyKey: string;
};

export type MineJob = {
  readonly publicationId: string;
  readonly delaySeconds: number;
  readonly idempotencyKey: string;
};

export type JobQueue<Job> = {
  readonly enqueue: (jobs: readonly Job[]) => Effect.Effect<void, EnqueueError>;
};

export class DrainSourceQueue extends Context.Service<
  DrainSourceQueue,
  JobQueue<DrainSourceJob>
>()('@job-market/engine/DrainSourceQueue') {}

export class MineQueue extends Context.Service<MineQueue, JobQueue<MineJob>>()(
  '@job-market/engine/MineQueue',
) {}
