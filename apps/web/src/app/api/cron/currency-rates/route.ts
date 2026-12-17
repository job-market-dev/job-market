import { Vacancies } from '@job-market/vacancies';
import { Effect } from 'effect';

import { runEffect, runtimeFor } from '../../../../runtime.ts';
import { hasCronSecret } from '../cron-secret.ts';

const cronRuntime = runtimeFor(Vacancies.CurrencyRates.layer);

const refreshCurrencyRates = Effect.fn('refreshCurrencyRates')(function* () {
  const currencyRates = yield* Vacancies.CurrencyRates;
  return yield* currencyRates.refresh();
});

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
