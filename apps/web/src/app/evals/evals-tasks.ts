import { Effect, Schema } from 'effect';
import { parse } from 'smol-toml';

import { EvalsGitHub } from './evals-github.ts';

const TASKS_DIR = 'evals/tasks';
const TASKS_FRESHNESS = { seconds: 600 } as const;

const DirEntry = Schema.Struct({ name: Schema.String, type: Schema.String });

const TaskToml = Schema.Struct({
  id: Schema.String,
  issue: Schema.Number,
  title: Schema.String,
  p2p: Schema.optional(Schema.Array(Schema.String)),
});

export type EvalTask = {
  readonly id: string;
  readonly issue: number;
  readonly title: string;
  readonly validated: boolean;
};

export const loadEvalTasks = Effect.fn('loadEvalTasks')(function* () {
  const github = yield* EvalsGitHub;
  const entries = yield* github.json(
    `contents/${TASKS_DIR}?ref=main`,
    Schema.Array(DirEntry),
    TASKS_FRESHNESS,
  );
  const tasks = yield* Effect.forEach(
    entries.filter(
      (entry) => entry.type === 'dir' && !entry.name.startsWith('_'),
    ),
    (entry) =>
      github
        .file('main', `${TASKS_DIR}/${entry.name}/task.toml`, TASKS_FRESHNESS)
        .pipe(
          Effect.map((text): unknown => parse(text)),
          Effect.flatMap(Schema.decodeUnknownEffect(TaskToml)),
        ),
    { concurrency: 8 },
  );
  return tasks
    .map((task): EvalTask => ({
      id: task.id,
      issue: task.issue,
      title: task.title,
      validated: task.p2p !== undefined,
    }))
    .toSorted((a, b) => Number(b.id) - Number(a.id));
});
