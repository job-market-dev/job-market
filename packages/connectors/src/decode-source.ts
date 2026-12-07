import { Clock, Duration, Effect, Option, Schema } from 'effect';

import { DEPTH_DAYS } from './contract.ts';
import type { DrainSource } from './contract.ts';
import { InvalidSourceConfig } from './invalid-source-config.ts';

export type SourceSchemas<Config, Cursor> = {
  readonly config: Schema.Decoder<Config>;
  readonly cursor: Schema.Decoder<Cursor>;
};

export type DecodedSource<Config, Cursor> = {
  readonly key: string;
  readonly config: Config;
  readonly cursor: Cursor | null;
  readonly since: Date;
};

const DEPTH = Duration.days(DEPTH_DAYS);

const STRICT = { onExcessProperty: 'error' } as const;

export const decodeSource = Effect.fn('decodeSource')(function* <
  Config,
  Cursor,
>(
  schemas: SourceSchemas<Config, Cursor>,
  source: DrainSource,
): Effect.fn.Return<DecodedSource<Config, Cursor>, InvalidSourceConfig> {
  const config = yield* Schema.decodeUnknownEffect(
    schemas.config,
    STRICT,
  )(source.config).pipe(
    Effect.mapError(
      (cause) => new InvalidSourceConfig({ sourceKey: source.key, cause }),
    ),
  );
  const cursor = Schema.decodeUnknownOption(
    schemas.cursor,
    STRICT,
  )(source.cursor);
  const now = yield* Clock.currentTimeMillis;
  return {
    key: source.key,
    config,
    cursor: Option.getOrNull(cursor),
    since: new Date(now - Duration.toMillis(DEPTH)),
  };
});
