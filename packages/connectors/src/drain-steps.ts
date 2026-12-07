import { Clock, Duration, Effect, Schema } from 'effect';

import { DEPTH_DAYS } from './contract.ts';
import type { DrainResult, DrainSource, SourceRead } from './contract.ts';
import { InvalidSourceConfig } from './invalid-source-config.ts';

export const STRICT = { onExcessProperty: 'error' } as const;

export const noConfigSchema = Schema.Record(Schema.String, Schema.Never);

const DEPTH = Duration.days(DEPTH_DAYS);

export const readSince = Effect.map(
  Clock.currentTimeMillis,
  (now) => new Date(now - Duration.toMillis(DEPTH)),
);

export function readFailed(source: DrainSource, error: Error): DrainResult {
  return {
    status: 'failed',
    inserted: 0,
    pendingIds: [],
    cursor: source.cursor,
    error,
  };
}

export function drainResult(
  read: SourceRead,
  pendingIds: readonly string[],
): DrainResult {
  const written = {
    inserted: pendingIds.length,
    pendingIds,
    cursor: read.cursor,
  };
  if (read.error !== undefined)
    return { status: 'failed', ...written, error: read.error };
  return { status: read.more === true ? 'more' : 'done', ...written };
}

export function invalidConfig(
  source: DrainSource,
  cause: unknown,
): DrainResult {
  return readFailed(
    source,
    new InvalidSourceConfig({ sourceKey: source.key, cause }),
  );
}
