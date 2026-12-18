'use server';

import { AgentEvals } from '@job-market/agent-evals';
import { Effect, Schema } from 'effect';
import { redirect } from 'next/navigation';

import { runEffect } from '../../../runtime.ts';
import { evalsRuntime } from '../evals-runtime.ts';

export type SaveConfigState = { readonly error: string } | undefined;

export type SaveMode = 'create' | 'update';

const saveEvalConfig = Effect.fn('saveEvalConfig')(function* (
  mode: SaveMode,
  input: unknown,
) {
  const config = yield* Schema.decodeUnknownEffect(AgentEvals.EvalConfigInput)(
    input,
  );
  const configs = yield* AgentEvals.EvalConfigs;
  if (mode === 'create') yield* configs.create(config);
  else if (!(yield* configs.update(config))) return null;
  return config.name;
});

export async function saveConfig(
  mode: SaveMode,
  input: unknown,
): Promise<SaveConfigState> {
  const result = await runEffect(evalsRuntime, saveEvalConfig(mode, input), {
    module: 'evals',
    name: 'Save eval config',
  });
  if (Schema.isSchemaError(result)) return { error: result.message };
  if (result instanceof AgentEvals.ConfigNameTaken)
    return { error: `Конфиг ${result.name} уже есть: выберите другое имя` };
  if (result instanceof Error)
    return { error: 'Не удалось сохранить. Подробности — в логах Vercel.' };
  if (result === null) return { error: 'Этого конфига больше нет в базе' };
  redirect(`/evals/configs/${result}`);
}

export async function archiveConfig(name: string): Promise<SaveConfigState> {
  const result = await runEffect(
    evalsRuntime,
    AgentEvals.EvalConfigs.use((configs) => configs.archive(name)),
    { module: 'evals', name: 'Archive eval config' },
  );
  if (result instanceof Error)
    return { error: 'Не удалось убрать конфиг. Подробности — в логах Vercel.' };
  redirect('/evals/configs');
}

export async function mainFileText(
  path: string,
): Promise<{ readonly text: string } | { readonly error: string }> {
  const problem = AgentEvals.filePathProblem(path);
  if (problem !== undefined) return { error: problem };
  const result = await runEffect(
    evalsRuntime,
    AgentEvals.EvalGitHub.use((github) => github.fileText(path)),
    { module: 'evals', name: 'Read main file', annotations: { path } },
  );
  if (result instanceof Error)
    return { error: `Не удалось прочитать ${path} из main` };
  return { text: result };
}
