import { Db } from '@job-market/database';
import type { Effect } from 'effect';

import { runEffect, runtimeFor } from '../../runtime.ts';

const geoRuntime = runtimeFor(Db.layer);

export function runGeoQuery<A, E>(
  effect: Effect.Effect<A, E, Db>,
  name: string,
  annotations: Readonly<Record<string, unknown>>,
): Promise<Error | A> {
  return runEffect(geoRuntime, effect, {
    module: 'geo-admin',
    name,
    annotations,
  });
}
