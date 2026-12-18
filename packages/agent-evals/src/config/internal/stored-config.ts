import type { EvalConfig } from '@job-market/database';
import { Effect, Schema } from 'effect';

import { EvalConfigSettings } from '../schemas.ts';
import type { StoredConfig } from '../types.ts';

const decodeSettings = Schema.decodeUnknownEffect(EvalConfigSettings);

export const storedConfigOf = Effect.fn('storedConfigOf')(function* (
  row: EvalConfig,
) {
  const settings = yield* decodeSettings(row.settings);
  const config: StoredConfig = {
    name: row.name,
    description: row.description,
    basedOn: row.basedOn,
    settings,
    updatedAt: row.updatedAt,
  };
  return config;
});
