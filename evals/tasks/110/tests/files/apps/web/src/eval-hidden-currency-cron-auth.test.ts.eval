import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { Db } from '@job-market/database';
import { sql } from 'drizzle-orm';
import { Effect } from 'effect';

const appDir = join(import.meta.dirname, '..');

function currencyCron(): { path: string; schedule: string } {
  const vercel = JSON.parse(readFileSync(join(appDir, 'vercel.json'), 'utf8')) as {
    crons?: { path: string; schedule: string }[];
  };
  const crons = (vercel.crons ?? []).filter((cron) => /currenc|rate|fx|exchange/i.test(cron.path));
  assert.equal(crons.length, 1, 'one cron for currency rates in apps/web/vercel.json');
  return crons[0]!;
}

async function routeHandler(): Promise<(request: Request) => Promise<Response>> {
  const module = (await import(join(appDir, 'src/app', currencyCron().path, 'route.ts'))) as {
    GET: (request: Request) => Promise<Response>;
  };
  return module.GET;
}

function query<T>(text: string): Promise<T[]> {
  return Effect.runPromise(
    Effect.gen(function* () {
      const db = yield* Db;
      const result = yield* db.execute(sql.raw(text));
      return (Array.isArray(result) ? result : (result as { rows: T[] }).rows) as T[];
    }).pipe(Effect.provide(Db.layer)),
  );
}

describe('currency rates cron: schedule, access and failures (issue #81)', () => {
  test('runs once a day', () => {
    assert.match(currencyCron().schedule.trim(), /^\d{1,2} \d{1,2} \* \* \*$/);
  });

  test('rejects a request without CRON_SECRET', async () => {
    const GET = await routeHandler();
    const response = await GET(new Request('http://localhost/api/cron'));
    assert.equal(response.status, 401);
  });

  test('a failed download answers 500 and keeps the old rates', async () => {
    await query(`INSERT INTO currency_rates (date, currency, usd_rate) VALUES ('2003-03-03', 'GBP', 1.25) ON CONFLICT DO NOTHING`);
    const realFetch = globalThis.fetch;
    globalThis.fetch = () => Promise.reject(new TypeError('fetch failed'));
    try {
      const GET = await routeHandler();
      const response = await GET(
        new Request('http://localhost/api/cron', { headers: { authorization: 'Bearer eval-secret' } }),
      );
      assert.equal(response.status, 500);
    } finally {
      globalThis.fetch = realFetch;
    }
    const rows = await query<{ usd_rate: string }>(
      `SELECT usd_rate::text AS usd_rate FROM currency_rates WHERE date = '2003-03-03' AND currency = 'GBP'`,
    );
    assert.equal(Number(rows[0]?.usd_rate), 1.25);
  });
});
