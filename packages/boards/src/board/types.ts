import type { BoardFetch } from '../fetcher/types.ts';

export type PollOutcome =
  | (BoardFetch & { readonly status: 'ok' })
  | { readonly status: 'failed'; readonly error: string };
