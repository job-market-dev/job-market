import { createHash } from 'node:crypto';

import { Connectors } from '@job-market/connectors';
import type { SourceRow } from '@job-market/db';
import { Clock, Effect, Option } from 'effect';

import { mineJobKey } from './mine-attempts.ts';
import { DrainSourceQueue, MineQueue } from './queues.ts';
import {
  REQUEUE_DELAY_SECONDS,
  runAfterDrain,
  scheduleAfterDrain,
} from './schedule.ts';
import { getSource, recordDrain } from './sources.ts';

export type DrainSourceJobInput = {
  readonly sourceId: string;
  readonly deadline: number;
};

type DrainSourceJobResult = {
  readonly status: 'done' | 'requeued' | 'failed' | 'skipped';
  readonly inserted: number;
};

function continuationKey(sourceId: string, cursor: unknown): string {
  const hash = createHash('sha256')
    .update(JSON.stringify(cursor ?? null))
    .digest('hex');
  return `${sourceId}:${hash}`;
}

function skipReason(source: Option.Option<Pick<SourceRow, 'enabled'>>): string {
  if (Option.isNone(source)) return 'source not found';
  return source.value.enabled ? 'connector not registered' : 'source disabled';
}

export const handleDrainSourceJob = Effect.fn('handleDrainSourceJob')(
  function* (input: DrainSourceJobInput) {
    const { sourceId, deadline } = input;
    const connectors = yield* Connectors;
    const drainQueue = yield* DrainSourceQueue;
    const mineQueue = yield* MineQueue;

    const found = yield* getSource(sourceId);
    const connector = Option.flatMap(
      Option.filter(found, (source) => source.enabled),
      (source) => connectors.get(source.connector),
    );
    if (Option.isNone(found) || Option.isNone(connector)) {
      yield* Effect.logInfo('Source drain skipped', {
        sourceId,
        reason: skipReason(found),
      });
      return { status: 'skipped', inserted: 0 } satisfies DrainSourceJobResult;
    }
    const source = found.value;

    const now = new Date(yield* Clock.currentTimeMillis);
    const result = yield* connector.value.drain(source, { deadline });

    yield* recordDrain(
      source.id,
      scheduleAfterDrain(source, result, now),
      runAfterDrain(result, now),
    );
    if (result.pendingIds.length > 0) {
      yield* mineQueue.enqueue(
        result.pendingIds.map((publicationId) => ({
          publicationId,
          delaySeconds: 0,
          idempotencyKey: mineJobKey(publicationId, 0),
        })),
      );
    }

    const { inserted } = result;
    const fields = {
      sourceId,
      connector: source.connector,
      key: source.key,
      inserted,
    };
    if (result.status === 'done') {
      yield* Effect.logInfo('Source drained', fields);
      return { status: 'done', inserted } satisfies DrainSourceJobResult;
    }
    if (result.status === 'failed') {
      yield* Effect.logWarning('Source drain failed', {
        ...fields,
        err: result.error,
      });
      return { status: 'failed', inserted } satisfies DrainSourceJobResult;
    }
    yield* drainQueue.enqueue([
      {
        sourceId,
        delaySeconds: REQUEUE_DELAY_SECONDS,
        idempotencyKey: continuationKey(sourceId, result.cursor),
      },
    ]);
    yield* Effect.logInfo('Source drain requeued', fields);
    return { status: 'requeued', inserted } satisfies DrainSourceJobResult;
  },
  Effect.annotateLogs({ module: 'engine' }),
);
