import { Effect } from 'effect';

import { ReadError } from './read-error.ts';
import type { Reader } from './reader.ts';

export type FakeReaderOptions = {
  readonly kind?: string;
  readonly label?: string;
  readonly match: (url: string) => string | null;
  readonly items?: Readonly<Record<string, string>>;
  readonly failCalls?: number;
  readonly dies?: boolean;
};

export type FakeReader = Reader & {
  readonly calls: readonly (readonly string[])[];
};

export function fakeReader(options: FakeReaderOptions): FakeReader {
  const calls: (readonly string[])[] = [];
  const items = options.items ?? {};
  const kind = options.kind ?? 'fake';

  const fetch = (ids: readonly string[]) =>
    Effect.suspend(() => {
      calls.push(ids);
      if (calls.length <= (options.failCalls ?? 0)) {
        const cause = new Error(
          `Fake reader failed on call ${String(calls.length)}`,
        );
        return options.dies === true
          ? Effect.die(cause)
          : Effect.fail(new ReadError({ reader: kind, cause }));
      }
      return Effect.succeed<ReadonlyMap<string, string>>(
        new Map(
          ids.flatMap((id) => {
            const body = items[id];
            return body === undefined ? [] : [[id, body] as const];
          }),
        ),
      );
    });

  return {
    kind,
    label: options.label ?? 'Страница',
    parseUrl: options.match,
    fetch,
    calls,
  };
}
