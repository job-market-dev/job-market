import { Effect } from 'effect';
import { HttpClientRequest } from 'effect/http';

import { EVALS_WORKFLOW } from '../constants.ts';
import { githubApi } from '../internal/github-api.ts';

export const dispatch = Effect.gen(function* () {
  const github = yield* githubApi;
  return Effect.fn('EvalGitHub.dispatch')(function* (runId: number) {
    yield* github.execute(
      HttpClientRequest.post(
        `/actions/workflows/${EVALS_WORKFLOW}/dispatches`,
      ).pipe(
        HttpClientRequest.setHeader('accept', 'application/vnd.github+json'),
        HttpClientRequest.bodyJsonUnsafe({
          ref: 'main',
          inputs: { run: String(runId) },
        }),
      ),
    );
  });
});
