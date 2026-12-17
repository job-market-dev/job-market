'use server';

import { AgentEvals } from '@job-market/agent-evals';
import { Effect, Schema } from 'effect';
import { redirect } from 'next/navigation';

import { runEffect } from '../../../runtime.ts';
import { evalsRuntime } from '../evals-runtime.ts';

const StartRunRequest = Schema.Struct({
  goal: Schema.String,
  tasks: Schema.NonEmptyArray(Schema.String),
  configs: Schema.NonEmptyArray(Schema.String),
  repeats: Schema.Int.check(
    Schema.isBetween({ minimum: 1, maximum: AgentEvals.MAX_REPEATS }),
  ),
  baselineConfig: Schema.NullOr(Schema.String),
});

export type StartRunState = { readonly error: string } | undefined;

const snapshotOf = Effect.fn('snapshotOf')(function* (name: string) {
  const configs = yield* AgentEvals.EvalConfigs;
  const config = yield* configs.get(name);
  if (config === undefined)
    return yield* new AgentEvals.RunNotAllowed({
      reason: `Конфига ${name} нет`,
    });
  const snapshot: AgentEvals.ConfigSnapshot = {
    name: config.name,
    description: config.description,
    settings: config.settings,
  };
  return snapshot;
});

const startEvalRun = Effect.fn('startEvalRun')(function* (input: unknown) {
  const request = yield* Schema.decodeUnknownEffect(StartRunRequest)(input);
  const runs = yield* AgentEvals.EvalRuns;
  const github = yield* AgentEvals.EvalGitHub;
  const [first, ...rest] = request.configs;
  const configs = yield* Effect.all(
    [snapshotOf(first), ...rest.map((name) => snapshotOf(name))] as const,
    { concurrency: 'unbounded' },
  );
  const id = yield* runs.create({
    goal: request.goal.trim(),
    tasks: request.tasks,
    configs,
    repeats: request.repeats,
    baselineConfig: request.baselineConfig,
  });
  yield* github
    .dispatch(id)
    .pipe(
      Effect.catch((error) =>
        Effect.logError('Workflow Evals не запустился', error).pipe(
          Effect.andThen(
            runs.finish(id, 'GitHub не принял запуск workflow Evals'),
          ),
        ),
      ),
    );
  return id;
});

export async function startRun(input: unknown): Promise<StartRunState> {
  const result = await runEffect(evalsRuntime, startEvalRun(input), {
    module: 'evals',
    name: 'Start eval run',
  });
  if (result instanceof AgentEvals.RunNotAllowed)
    return { error: result.reason };
  if (result instanceof Error)
    return { error: 'Не удалось создать прогон. Подробности — в логах.' };
  redirect(`/evals/runs/${result}`);
}
