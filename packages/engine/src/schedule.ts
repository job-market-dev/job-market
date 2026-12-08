import { createHash } from 'node:crypto';

import type { DrainResult } from '@job-market/connectors';
import type { SourceRow } from '@job-market/db';

import type { SourceRunToSave, SourceSchedule } from './sources.ts';

export const REQUEUE_DELAY_SECONDS = 60;

export const TICK_LIMIT = 2000;

const SPREAD_SECONDS = 600;

export const MINUTE_MS = 60 * 1000;

const MAX_PAUSE_MS = 24 * 60 * MINUTE_MS;

export function spreadDelay(sourceId: string): number {
  return (
    createHash('sha256').update(sourceId).digest().readUInt32BE(0) %
    SPREAD_SECONDS
  );
}

export function nextRunAt(
  now: Date,
  intervalMinutes: number,
  failures: number,
): Date {
  const pause = Math.min(
    intervalMinutes * MINUTE_MS * 2 ** failures,
    MAX_PAUSE_MS,
  );
  return new Date(now.getTime() + pause);
}

export function lastErrorText(error: Error): string {
  const cause = error.cause instanceof Error ? `: ${error.cause.message}` : '';
  return `${error.message}${cause}`;
}

export function scheduleAfterDrain(
  source: Pick<SourceRow, 'intervalMinutes' | 'consecutiveFailures'>,
  result: DrainResult,
  now: Date,
): SourceSchedule {
  if (result.status === 'done') {
    return {
      lastFetchedAt: now,
      lastSuccessAt: now,
      consecutiveFailures: 0,
      lastError: null,
    };
  }
  if (result.status !== 'failed') return { lastFetchedAt: now };
  const failures = source.consecutiveFailures + 1;
  return {
    lastFetchedAt: now,
    consecutiveFailures: failures,
    lastError: lastErrorText(result.error),
    nextRunAt: nextRunAt(now, source.intervalMinutes, failures),
  };
}

export function runAfterDrain(result: DrainResult, now: Date): SourceRunToSave {
  return {
    status: result.status,
    inserted: result.inserted,
    error: result.status === 'failed' ? lastErrorText(result.error) : null,
    startedAt: now,
  };
}
