import { Layer } from 'effect';
import type { Effect } from 'effect';

import { runEffect, runtimeFor } from '../../runtime.ts';
import { EvalConfigs } from './evals-configs.ts';
import { EvalsGitHub } from './evals-github.ts';

const evalsRuntime = runtimeFor(
  Layer.mergeAll(EvalsGitHub.layer, EvalConfigs.layer),
);

export function runEvals<A, E>(
  effect: Effect.Effect<A, E, EvalsGitHub | EvalConfigs>,
  name: string,
  annotations: Readonly<Record<string, unknown>> = {},
): Promise<Error | A> {
  return runEffect(evalsRuntime, effect, {
    module: 'evals',
    name,
    annotations,
  });
}
