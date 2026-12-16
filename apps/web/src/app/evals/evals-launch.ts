import { TRIAL_LIMIT } from '@job-market/evals/config-rules';
import { Effect, Schema } from 'effect';

import { EvalConfigs, workflowConfigOf } from './evals-configs.ts';
import { EvalsGitHub } from './evals-github.ts';
import { EVALS_WORKFLOW } from './evals-links.ts';

class EvalLaunchRefused extends Schema.TaggedError<EvalLaunchRefused>()(
  'EvalLaunchRefused',
  { reason: Schema.String },
) {}

export type EvalLaunch = {
  readonly tasks: readonly string[];
  readonly configs: readonly string[];
  readonly repeats: number;
  readonly branch: string;
};

const ActiveRuns = Schema.Struct({ total_count: Schema.Number });

const Branches = Schema.Array(Schema.Struct({ name: Schema.String }));

function launchProblem(launch: EvalLaunch): string | undefined {
  const total = launch.tasks.length * launch.configs.length * launch.repeats;
  if (total === 0) return 'Выбери хотя бы одну задачу и один конфиг.';
  if (!Number.isInteger(launch.repeats) || launch.repeats < 1)
    return 'Повторов должно быть целое число от 1.';
  if (total > TRIAL_LIMIT)
    return `Попыток ${total}, а за один прогон можно не больше ${TRIAL_LIMIT}.`;
  return undefined;
}

const countActiveRuns = Effect.fn('countActiveRuns')(function* () {
  const github = yield* EvalsGitHub;
  const counts = yield* Effect.forEach(
    ['in_progress', 'queued'],
    (status) =>
      github.json(
        `${EVALS_WORKFLOW}/runs?status=${status}&per_page=1`,
        ActiveRuns,
        'live',
      ),
    { concurrency: 2 },
  );
  return counts.reduce((sum, count) => sum + count.total_count, 0);
});

export const launchEvalRun = Effect.fn('launchEvalRun')(function* (
  launch: EvalLaunch,
) {
  const problem = launchProblem(launch);
  if (problem !== undefined)
    return yield* new EvalLaunchRefused({ reason: problem });
  if ((yield* countActiveRuns()) > 0)
    return yield* new EvalLaunchRefused({
      reason:
        'Сейчас идёт другой прогон. Новый можно запустить, когда он закончится или его остановят.',
    });
  const evalConfigs = yield* EvalConfigs;
  const configs = yield* evalConfigs.byNames(launch.configs);
  if (configs.length !== launch.configs.length)
    return yield* new EvalLaunchRefused({
      reason: 'Какого-то из выбранных конфигов нет в базе.',
    });
  const github = yield* EvalsGitHub;
  yield* github.post(`${EVALS_WORKFLOW}/dispatches`, {
    ref: launch.branch,
    inputs: {
      tasks: launch.tasks.join(','),
      configs: launch.configs.join(','),
      repeats: String(launch.repeats),
      configs_json: JSON.stringify(
        configs.map((config) => workflowConfigOf(config)),
      ),
    },
  });
});

export const cancelEvalRun = Effect.fn('cancelEvalRun')(function* (id: number) {
  const github = yield* EvalsGitHub;
  yield* github.post(`actions/runs/${id}/cancel`, {});
});

export const listBranches = Effect.fn('listBranches')(function* () {
  const github = yield* EvalsGitHub;
  const branches = yield* github.json('branches?per_page=100', Branches, {
    seconds: 60,
  });
  return branches.map((branch) => branch.name);
});
