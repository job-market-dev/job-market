import { Db } from '@job-market/database';
import { Layer } from 'effect';
import type { Effect } from 'effect';

import { runEffect, runtimeFor } from '../../runtime.ts';
import { EvalsGitHub } from './evals-github.ts';

const evalsRuntime = runtimeFor(Layer.mergeAll(EvalsGitHub.layer, Db.layer));

export function runEvals<A, E>(
  effect: Effect.Effect<A, E, EvalsGitHub | Db>,
  name: string,
  annotations: Readonly<Record<string, unknown>> = {},
): Promise<Error | A> {
  return runEffect(evalsRuntime, effect, {
    module: 'evals',
    name,
    annotations,
  });
}
