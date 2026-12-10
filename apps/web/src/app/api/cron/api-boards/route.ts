import { timingSafeEqual } from 'node:crypto';

import { BoardPipeline } from '@job-market/api-boards';
import { log } from '@job-market/logger';
import { Effect } from 'effect';

import { runEffect, runtimeFor } from '../../../../runtime.ts';

const cronLog = log.with({ module: 'cron-api-boards' });

const cronRuntime = runtimeFor(BoardPipeline.layer);

const runBoardPipeline = Effect.fn('runBoardPipeline')(function* () {
  const pipeline = yield* BoardPipeline;
  return yield* pipeline.run();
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

  const run = await runEffect(cronRuntime, runBoardPipeline());
  if (run instanceof Error) {
    cronLog.error('API boards run failed', { err: run });
    return new Response('API boards run failed', { status: 500 });
  }
  cronLog.info('API boards run finished', run);
  return Response.json(run);
}
