import { Effect } from 'effect';

import { EvalConfigs } from '../../evals-configs.ts';
import { loadEvalRun } from '../../evals-runs.ts';
import { loadEvalTasks } from '../../evals-tasks.ts';
import type { TaskInfo } from './run-tasks.tsx';

export const loadRunPage = Effect.fn('loadRunPage')(function* (id: number) {
  const evalConfigs = yield* EvalConfigs;
  const { run, tasks, configs } = yield* Effect.all(
    {
      run: loadEvalRun(id),
      tasks: loadEvalTasks(),
      configs: evalConfigs.list(),
    },
    { concurrency: 'unbounded' },
  );
  const descriptions: Record<string, string> = Object.fromEntries(
    configs.map((config) => [config.name, config.description]),
  );
  const info: Record<string, TaskInfo> = Object.fromEntries(
    tasks.map((task) => [task.id, { issue: task.issue, title: task.title }]),
  );
  return { run, descriptions, info };
});
