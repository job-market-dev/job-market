import { Db, evalRunTasks } from '@job-market/database';
import { Effect } from 'effect';

import type { PlannedTask } from '../schemas.ts';

export const addTasks = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('EvalRuns.addTasks')(function* (
    runId: number,
    tasks: readonly PlannedTask[],
  ) {
    if (tasks.length === 0) return;
    yield* db
      .insert(evalRunTasks)
      .values(
        tasks.map((task) => ({
          runId,
          task: task.task,
          issue: task.issue,
          title: task.title,
          instruction: task.instruction,
          baseSha: task.base_sha,
          referenceSha: task.reference_sha,
          referenceFiles: task.reference_files,
        })),
      )
      .onConflictDoNothing();
  });
});
