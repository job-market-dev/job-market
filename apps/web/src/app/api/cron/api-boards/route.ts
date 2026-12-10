import { timingSafeEqual } from 'node:crypto';

import { BoardFetcher, runBoardPipeline } from '@job-market/api-boards';
import { Db } from '@job-market/database';
import { Duration, Effect, Exit, Layer } from 'effect';

import { runEffect, runtimeFor } from '../../../../runtime.ts';

const cronRuntime = runtimeFor(Layer.mergeAll(BoardFetcher.layer, Db.layer));

const runAndLogBoardPipeline = Effect.fn('runAndLogBoardPipeline')(
  function* () {
    const [duration, exit] = yield* Effect.timed(
      Effect.exit(runBoardPipeline()),
    );
    const durationMs = Duration.toMillis(duration);
    if (Exit.isFailure(exit)) {
      yield* Effect.logError('API boards run failed', exit.cause).pipe(
        Effect.annotateLogs({ status: 'failed', durationMs }),
      );
      return yield* exit;
    }
    const { boards, fetched, inserted } = exit.value;
    yield* Effect.logInfo('API boards run finished').pipe(
      Effect.annotateLogs({
        status: 'ok',
        boards,
        fetched,
        inserted,
        durationMs,
      }),
    );
    return exit.value;
  },
  Effect.annotateLogs({ module: 'cron-api-boards' }),
);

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

  const run = await runEffect(cronRuntime, runAndLogBoardPipeline());
  if (run instanceof Error)
    return new Response('API boards run failed', { status: 500 });
  return Response.json(run);
}
