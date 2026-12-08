import { tick } from '@job-market/engine';
import { log } from '@job-market/logger';

import { runEngine } from '../../../../engine/runtime.ts';

const routeLog = log.with({ module: 'engine', step: 'tick-route' });

export const maxDuration = 60;

const SECRET_ENV = 'CRON_SECRET';

export async function GET(request: Request): Promise<Response> {
  const secret = process.env[SECRET_ENV];
  if (secret === undefined || secret === '') {
    routeLog.error('Cron secret is not set', { env: SECRET_ENV });
    return Response.json(
      { error: `${SECRET_ENV} is not set` },
      { status: 500 },
    );
  }
  if (request.headers.get('authorization') !== `Bearer ${secret}`) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const result = await runEngine(tick());
  if (result instanceof Error) {
    routeLog.error('Tick failed', { err: result });
    return Response.json({ error: result.message }, { status: 500 });
  }
  return Response.json(result);
}
