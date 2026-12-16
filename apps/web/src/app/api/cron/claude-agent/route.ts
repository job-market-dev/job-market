import { Config, Effect } from 'effect';
import { FetchHttpClient, HttpClient, HttpClientRequest } from 'effect/http';

import { runEffect, runtimeFor } from '../../../../runtime.ts';
import { hasCronSecret } from '../cron-secret.ts';

const AGENT_WORKFLOW_DISPATCH_URL =
  'https://api.github.com/repos/job-market-dev/job-market/actions/workflows/claude-agent.yml/dispatches';

const cronRuntime = runtimeFor(FetchHttpClient.layer);

const dispatchAgent = Effect.fn('dispatchAgent')(function* () {
  const token = yield* Config.Redacted('GITHUB_DISPATCH_TOKEN');
  const client = (yield* HttpClient.HttpClient).pipe(HttpClient.filterStatusOk);
  const request = HttpClientRequest.post(AGENT_WORKFLOW_DISPATCH_URL).pipe(
    HttpClientRequest.bearerToken(token),
    HttpClientRequest.setHeader('accept', 'application/vnd.github+json'),
    HttpClientRequest.bodyJsonUnsafe({ ref: 'main' }),
  );
  yield* client.execute(request);
  return { dispatched: true };
});

export async function GET(request: Request): Promise<Response> {
  if (!hasCronSecret(request))
    return new Response('Unauthorized', { status: 401 });

  const run = await runEffect(cronRuntime, dispatchAgent(), {
    module: 'cron-claude-agent',
    name: 'Claude agent dispatch',
    summary: (result) => result,
  });
  if (run instanceof Error)
    return new Response('Claude agent dispatch failed', { status: 500 });
  return Response.json(run);
}
