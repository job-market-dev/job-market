import { AgentEvals } from '@job-market/agent-evals';
import { Effect } from 'effect';

import { runEffect } from '../../../../runtime.ts';
import { evalsRuntime } from '../../evals-runtime.ts';
import { loadRunParams } from './run-url.ts';
import type { TaskFilter } from './run-url.ts';
import { configRows, visibleTasks } from './run-view.ts';

type RunQuery = Readonly<{ base: string | null; show: TaskFilter }>;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const loadRun = Effect.fn('loadEvalRun')(function* (
  id: number,
  query: RunQuery,
) {
  const runs = yield* AgentEvals.EvalRuns;
  const trials = yield* AgentEvals.EvalTrials;
  const run = yield* runs.get(id);
  if (run === undefined) return null;
  const list = yield* trials.listByRun(id);
  const titles = new Map(
    list.map((trial) => [trial.task, trial.result?.title ?? '']),
  );
  const configNames = run.configs.map((config) => config.name);
  const baseline =
    query.base !== null && configNames.includes(query.base)
      ? query.base
      : (run.baselineConfig ?? configNames[0] ?? null);
  return {
    run,
    trials: list,
    titles,
    configNames,
    baseline,
    rows: configRows(run.configs, list, baseline),
    tasks: visibleTasks(run.tasks, configNames, list, query.show),
    active: run.status === 'queued' || run.status === 'running',
  };
});

export type RunData = Exclude<Effect.Success<ReturnType<typeof loadRun>>, null>;

export async function loadRunPage(id: number, searchParams: SearchParams) {
  const query = await loadRunParams(searchParams);
  return runEffect(evalsRuntime, loadRun(id, query), {
    module: 'evals',
    name: 'Eval run page',
    annotations: { runId: id },
  });
}
