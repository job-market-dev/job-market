import type { PublicationState } from './publications.ts';
import { lastErrorText, MINUTE_MS } from './schedule.ts';

const MAX_MINE_ATTEMPTS = 3;

const MINE_RETRY_DELAY_SECONDS = 300;

const CLAIM_TIMEOUT_MINUTES = 15;

export function claimStaleBefore(now: Date): Date {
  return new Date(now.getTime() - CLAIM_TIMEOUT_MINUTES * MINUTE_MS);
}

export function stateAfterMineError(
  attempts: number,
  error: Error,
  now: Date,
): {
  readonly state: PublicationState;
  readonly retryDelaySeconds?: number;
} {
  const lastError = lastErrorText(error);
  if (attempts >= MAX_MINE_ATTEMPTS) {
    return { state: { status: 'failed', lastError, processedAt: now } };
  }
  return {
    state: { status: 'pending', lastError },
    retryDelaySeconds: MINE_RETRY_DELAY_SECONDS * 2 ** (attempts - 1),
  };
}

export function mineJobKey(publicationId: string, attempts: number): string {
  return `${publicationId}:${String(attempts)}`;
}
