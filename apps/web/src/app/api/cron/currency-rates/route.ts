import { Db } from '@job-market/database';
import {
  CurrencyRateFetcher,
  refreshCurrencyRates,
} from '@job-market/vacancies';
import { Layer } from 'effect';

import { runEffect, runtimeFor } from '../../../../runtime.ts';
import { hasCronSecret } from '../cron-secret.ts';

const cronRuntime = runtimeFor(
  Layer.mergeAll(CurrencyRateFetcher.layer, Db.layer),
);

export async function GET(request: Request): Promise<Response> {
  if (!hasCronSecret(request))
    return new Response('Unauthorized', { status: 401 });

  const run = await runEffect(cronRuntime, refreshCurrencyRates(), {
    module: 'cron-currency-rates',
    name: 'Currency rates run',
    summary: ({ date, currencies }) => ({ date, currencies }),
  });
  if (run instanceof Error)
    return new Response('Currency rates run failed', { status: 500 });
  return Response.json(run);
}
