import {
  BoardFetcher,
  RawJobExtractor,
  runBoardPipeline,
  runRawJobParsing,
} from '@job-market/api-boards';
import { Db } from '@job-market/database';
import { Effect, Layer } from 'effect';

import { runEffect, runtimeFor } from '../../../../runtime.ts';
import { hasCronSecret } from '../cron-secret.ts';

export const maxDuration = 300;

const cronRuntime = runtimeFor(
  Layer.mergeAll(BoardFetcher.layer, RawJobExtractor.layer, Db.layer),
);

const runCron = Effect.fn('runCron')(function* () {
  const { boards, failed, fetched, inserted } = yield* runBoardPipeline();
  const parsing = yield* runRawJobParsing();
  return { boards, failedBoards: failed, fetched, inserted, parsing };
});

export async function GET(request: Request): Promise<Response> {
  if (!hasCronSecret(request))
    return new Response('Unauthorized', { status: 401 });

  const run = await runEffect(cronRuntime, runCron(), {
    module: 'cron-api-boards',
    name: 'API boards run',
    summary: ({ parsing, ...polling }) => ({ ...polling, ...parsing }),
  });
  if (run instanceof Error)
    return new Response('API boards run failed', { status: 500 });
  return Response.json(run);
}
