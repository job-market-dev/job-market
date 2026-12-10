import { timingSafeEqual } from 'node:crypto';

import { BoardFetcher, runBoardPipeline } from '@job-market/api-boards';
import { Db } from '@job-market/database';
import { Effect, Layer } from 'effect';

import { runEffect, runtimeFor } from '../../../../runtime.ts';

const cronRuntime = runtimeFor(Layer.mergeAll(BoardFetcher.layer, Db.layer));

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

  const run = await runEffect(
    cronRuntime,
    runBoardPipeline().pipe(
      Effect.tap((summary) =>
        Effect.logInfo('API boards run finished').pipe(
          Effect.annotateLogs(summary),
        ),
      ),
      Effect.tapCause((cause) =>
        Effect.logError('API boards run failed', cause),
      ),
      Effect.annotateLogs({ module: 'cron-api-boards' }),
    ),
  );
  if (run instanceof Error)
    return new Response('API boards run failed', { status: 500 });
  return Response.json(run);
}
