import { Config, Effect } from 'effect';
import { HttpClient, HttpClientRequest } from 'effect/http';

import { REPOSITORY } from '../constants.ts';

const REQUEST_TIMEOUT = '20 seconds';

const authorize = Effect.fn('authorizeGitHubRequest')(function* (
  request: HttpClientRequest.HttpClientRequest,
) {
  const token = yield* Config.Redacted('GITHUB_DISPATCH_TOKEN');
  return request.pipe(
    HttpClientRequest.prependUrl(`https://api.github.com/repos/${REPOSITORY}`),
    HttpClientRequest.bearerToken(token),
    HttpClientRequest.setHeader('x-github-api-version', '2022-11-28'),
  );
});

export const githubApi = Effect.gen(function* () {
  return (yield* HttpClient.HttpClient).pipe(
    HttpClient.mapRequestEffect(authorize),
    HttpClient.filterStatusOk,
    HttpClient.transformResponse(Effect.timeout(REQUEST_TIMEOUT)),
  );
});

export function rawFileRequest(
  path: string,
): HttpClientRequest.HttpClientRequest {
  return HttpClientRequest.get(`/contents/${path}`).pipe(
    HttpClientRequest.setUrlParam('ref', 'main'),
    HttpClientRequest.setHeader('accept', 'application/vnd.github.raw+json'),
  );
}
