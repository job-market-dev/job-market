import { DrainSourceQueue, EnqueueError, MineQueue } from '@job-market/engine';
import type { DrainSourceJob, JobQueue, MineJob } from '@job-market/engine';
import { sendBatch } from '@vercel/queue';
import type { BatchSendMessage, BatchSendResult } from '@vercel/queue';
import { Effect, Layer, Schema } from 'effect';

export const DRAIN_SOURCE_TOPIC = 'drain-source';
const MINE_TOPIC = 'mine';

const SEND_BATCH_LIMIT = 100;

export const DrainSourceMessage = Schema.Struct({
  v: Schema.Literal(1),
  sourceId: Schema.String,
});
export const MineMessage = Schema.Struct({
  v: Schema.Literal(1),
  publicationId: Schema.String,
});

export type SendBatch = (
  topic: string,
  messages: readonly Readonly<BatchSendMessage>[],
) => Promise<readonly Readonly<BatchSendResult>[]>;

function rejection(
  results: readonly Readonly<BatchSendResult>[],
): { readonly count: number; readonly error: string } | undefined {
  let count = 0;
  let error = '';
  for (const result of results) {
    if (result.status !== 'failed') continue;
    if (count === 0) error = result.error;
    count += 1;
  }
  return count === 0 ? undefined : { count, error };
}

type QueueJob = {
  readonly delaySeconds: number;
  readonly idempotencyKey: string;
};

function vercelJobQueue<Job extends QueueJob>(
  topic: string,
  toPayload: (job: Job) => unknown,
  send: SendBatch = sendBatch,
): JobQueue<Job> {
  return {
    enqueue: Effect.fn('vercelJobQueue.enqueue')(function* (
      jobs: readonly Job[],
    ) {
      for (let start = 0; start < jobs.length; start += SEND_BATCH_LIMIT) {
        const messages = jobs
          .slice(start, start + SEND_BATCH_LIMIT)
          .map((job) => ({
            payload: toPayload(job),
            delaySeconds: job.delaySeconds,
            idempotencyKey: job.idempotencyKey,
          }));
        const results = yield* Effect.tryPromise({
          try: async () => send(topic, messages),
          catch: (cause) => new EnqueueError({ queue: topic, cause }),
        });
        const rejected = rejection(results);
        if (rejected !== undefined) {
          return yield* new EnqueueError({
            queue: topic,
            cause: new Error(
              `Queue ${topic} rejected ${String(rejected.count)} of ${String(messages.length)} messages: ${rejected.error}`,
            ),
          });
        }
      }
    }),
  };
}

export function drainSourceQueue(send?: SendBatch): JobQueue<DrainSourceJob> {
  return vercelJobQueue(
    DRAIN_SOURCE_TOPIC,
    (job: DrainSourceJob): typeof DrainSourceMessage.Type => ({
      v: 1,
      sourceId: job.sourceId,
    }),
    send,
  );
}

export function mineQueue(send?: SendBatch): JobQueue<MineJob> {
  return vercelJobQueue(
    MINE_TOPIC,
    (job: MineJob): typeof MineMessage.Type => ({
      v: 1,
      publicationId: job.publicationId,
    }),
    send,
  );
}

export const VercelQueuesLive = Layer.mergeAll(
  Layer.succeed(DrainSourceQueue, drainSourceQueue()),
  Layer.succeed(MineQueue, mineQueue()),
);
