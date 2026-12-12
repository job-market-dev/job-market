import { timingSafeEqual } from 'node:crypto';

import {
  BoardFetcher,
  RawJobExtractor,
  runBoardPipeline,
  runRawJobParsing,
} from '@job-market/api-boards';
import { Db } from '@job-market/database';
import { Duration, Effect, Exit, Layer } from 'effect';

import { runEffect, runtimeFor } from '../../../../runtime.ts';

export const maxDuration = 300;

const cronRuntime = runtimeFor(
  Layer.mergeAll(BoardFetcher.layer, RawJobExtractor.layer, Db.layer),
);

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

const runAndLogRawJobParsing = Effect.fn('runAndLogRawJobParsing')(
  function* () {
    const [duration, exit] = yield* Effect.timed(
      Effect.exit(runRawJobParsing()),
    );
    const durationMs = Duration.toMillis(duration);
    if (Exit.isFailure(exit)) {
      yield* Effect.logError('API raw jobs parse failed', exit.cause).pipe(
        Effect.annotateLogs({ status: 'failed', durationMs }),
      );
      return yield* exit;
    }
    yield* Effect.logInfo('API raw jobs parse finished').pipe(
      Effect.annotateLogs({ status: 'ok', ...exit.value, durationMs }),
    );
    return exit.value;
  },
  Effect.annotateLogs({ module: 'cron-api-boards' }),
);

const runCron = Effect.fn('runCron')(function* () {
  const polling = yield* Effect.exit(runAndLogBoardPipeline());
  const parsing = yield* runAndLogRawJobParsing();
  const boards = yield* polling;
  return { ...boards, parsing };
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

  const run = await runEffect(cronRuntime, runCron());
  if (run instanceof Error)
    return new Response('API boards run failed', { status: 500 });
  return Response.json(run);
}
