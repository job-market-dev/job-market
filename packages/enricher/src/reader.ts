import type { Effect } from 'effect';

import type { ReadError } from './read-error.ts';

export type Reader = {
  readonly kind: string;
  readonly label: string;
  readonly parseUrl: (url: string) => string | null;
  readonly fetch: (
    ids: readonly string[],
  ) => Effect.Effect<ReadonlyMap<string, string>, ReadError>;
};

export const ACTOR_WAIT_SECS = 60;
