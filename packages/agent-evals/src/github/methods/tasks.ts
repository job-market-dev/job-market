import { Effect, Schema } from 'effect';
import { HttpClientRequest } from 'effect/http';

import { githubApi, rawFileRequest } from '../internal/github-api.ts';
import { evalTaskOf } from '../internal/task-toml.ts';

const TASK_DIR = /^\d+$/u;

const DirectoryEntries = Schema.Array(
  Schema.Struct({ name: Schema.String, type: Schema.String }),
);

export const tasks = Effect.gen(function* () {
  const github = yield* githubApi;
  return Effect.fn('EvalGitHub.tasks')(function* () {
    const listing = yield* github
      .execute(
        HttpClientRequest.get('/contents/evals/tasks').pipe(
          HttpClientRequest.setUrlParam('ref', 'main'),
        ),
      )
      .pipe(
        Effect.flatMap((response) => response.json),
        Effect.flatMap(Schema.decodeUnknownEffect(DirectoryEntries)),
      );
    const ids = listing
      .filter((entry) => entry.type === 'dir' && TASK_DIR.test(entry.name))
      .map((entry) => entry.name);
    const found = yield* Effect.forEach(
      ids,
      (id) =>
        github.execute(rawFileRequest(`evals/tasks/${id}/task.toml`)).pipe(
          Effect.flatMap((response) => response.text),
          Effect.map((toml) => evalTaskOf(id, toml)),
        ),
      { concurrency: 8 },
    );
    return found
      .filter((task) => task !== undefined)
      .toSorted((a, b) => Number(b.id) - Number(a.id));
  });
});
