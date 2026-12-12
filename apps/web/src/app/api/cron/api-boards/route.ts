import { timingSafeEqual } from 'node:crypto';

import {
  BoardFetcher,
  RawJobExtractor,
  runBoardPipeline,
  runRawJobParsing,
} from '@job-market/api-boards';
import { Db } from '@job-market/database';
import { Effect, Layer } from 'effect';

import { runEffect, runtimeFor } from '../../../../runtime.ts';

export const maxDuration = 300;

const cronRuntime = runtimeFor(
  Layer.mergeAll(BoardFetcher.layer, RawJobExtractor.layer, Db.layer),
);

const runCron = Effect.fn('runCron')(function* () {
  const { boards, fetched, inserted } = yield* runBoardPipeline();
  const parsing = yield* runRawJobParsing();
  return { boards, fetched, inserted, parsing };
});

function hasCronSecret(request: Request): boolean {
  const secret = process.env['CRON_SECRET'];
  if (secret === undefined || secret === '') return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const received = Buffer.from(request.headers.get('authorization') ?? '');
  return (
    received.length === expected.length && timingSafeEqual(received, expected)
  );
}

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
