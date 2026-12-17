import { Boards } from '@job-market/boards';
import { Effect, Layer } from 'effect';

import { providerVacancyQueueLayer } from '../../../../provider-vacancy-queue.ts';
import { runEffect, runtimeFor } from '../../../../runtime.ts';
import { hasCronSecret } from '../cron-secret.ts';

export const maxDuration = 300;

const cronRuntime = runtimeFor(
  Boards.Scheduler.layer.pipe(Layer.provide(providerVacancyQueueLayer)),
);

const runScheduler = Effect.fn('runScheduler')(function* () {
  const scheduler = yield* Boards.Scheduler;
  return yield* scheduler.run();
});

export async function GET(request: Request): Promise<Response> {
  if (!hasCronSecret(request))
    return new Response('Unauthorized', { status: 401 });

  const run = await runEffect(cronRuntime, runScheduler(), {
    module: 'cron-api-boards',
    name: 'API boards run',
    summary: ({
      boards,
      failedBoards,
      fetched,
      inserted,
      changed,
      closed,
      queued,
    }) => ({
      boards,
      failedBoards,
      fetched,
      inserted,
      changed,
      closed,
      queued,
    }),
  });
  if (run instanceof Error)
    return new Response('API boards run failed', { status: 500 });
  return Response.json(run);
}
