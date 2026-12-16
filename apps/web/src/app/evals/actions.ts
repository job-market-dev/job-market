'use server';

import type { NewEvalConfig } from '@job-market/database';
import { Effect } from 'effect';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { EvalConfigs } from './evals-configs.ts';
import { configFromForm, launchFromForm } from './evals-forms.ts';
import { cancelEvalRun, launchEvalRun } from './evals-launch.ts';
import { runEvals } from './evals-runtime.ts';

export type ActionState = { readonly error: string | undefined };

export async function cancelRun(formData: FormData): Promise<void> {
  const id = Number(formData.get('id'));
  if (!Number.isSafeInteger(id) || id <= 0) return;
  await runEvals(cancelEvalRun(id), 'Cancel eval run', { id });
  revalidatePath(`/evals/runs/${id}`);
}

export async function launchRun(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const launch = launchFromForm(formData);
  const result = await runEvals(
    launchEvalRun(launch).pipe(
      Effect.as(null),
      Effect.catchTag('EvalLaunchRefused', (refused) =>
        Effect.succeed(refused.reason),
      ),
    ),
    'Launch eval run',
    { ...launch },
  );
  if (result instanceof Error)
    return { error: 'GitHub не принял запуск. Подробности — в логах.' };
  if (result !== null) return { error: result };
  redirect('/evals');
}

const insertConfig = Effect.fn('saveConfig')(function* (config: NewEvalConfig) {
  const evalConfigs = yield* EvalConfigs;
  yield* evalConfigs.insert(config);
});

export async function saveConfig(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const config = configFromForm(formData);
  if (typeof config === 'string') return { error: config };
  const result = await runEvals(insertConfig(config), 'Save eval config', {
    name: config.name,
  });
  if (result instanceof Error)
    return {
      error:
        'Не удалось сохранить: имя занято, родителя нет или база недоступна. Подробности — в логах.',
    };
  redirect(`/evals/configs/${encodeURIComponent(config.name)}`);
}
