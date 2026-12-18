import { Effect } from 'effect';

import { githubApi, rawFileRequest } from '../internal/github-api.ts';

export const fileText = Effect.gen(function* () {
  const github = yield* githubApi;
  return Effect.fn('EvalGitHub.fileText')(function* (path: string) {
    return yield* github
      .execute(rawFileRequest(path))
      .pipe(Effect.flatMap((response) => response.text));
  });
});
