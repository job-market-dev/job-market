import { Effect, Schema } from 'effect';
import { HttpClientRequest } from 'effect/http';

import { isAgentsMd, skillOf } from '../../config/functions.ts';
import { githubApi } from '../internal/github-api.ts';
import type { LayerFiles } from '../types.ts';

const Tree = Schema.Struct({
  tree: Schema.Array(
    Schema.Struct({ path: Schema.String, type: Schema.String }),
  ),
});

export const layerFiles = Effect.gen(function* () {
  const github = yield* githubApi;
  return Effect.fn('EvalGitHub.layerFiles')(function* () {
    const { tree } = yield* github
      .execute(
        HttpClientRequest.get('/git/trees/main').pipe(
          HttpClientRequest.setUrlParam('recursive', '1'),
        ),
      )
      .pipe(
        Effect.flatMap((response) => response.json),
        Effect.flatMap(Schema.decodeUnknownEffect(Tree)),
      );
    const files = tree
      .filter((entry) => entry.type === 'blob')
      .map((entry) => entry.path);
    const skills = new Set(
      files.map((path) => skillOf(path)).filter((skill) => skill !== undefined),
    );
    const found: LayerFiles = {
      agentsMd: files
        .filter((path) => isAgentsMd(path) && !path.startsWith('evals/tasks/'))
        .toSorted(),
      skills: [...skills].toSorted(),
    };
    return found;
  });
});
