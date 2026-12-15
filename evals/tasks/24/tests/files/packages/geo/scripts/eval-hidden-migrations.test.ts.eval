import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

const repoDir = join(import.meta.dirname, '..', '..', '..');
const migrationsDir = join(repoDir, 'packages/database/migrations');
const databaseUrl = process.env.EVAL_DATABASE_URL ?? 'postgres://job_market:job_market@localhost:5433/job_market_test';

type PgClient = {
  connect(): Promise<void>;
  query(sql: string): Promise<{ rows: Record<string, unknown>[] }>;
  end(): Promise<void>;
};
const { Client } = createRequire(join(repoDir, 'node_modules/.pnpm/node_modules/noop.js'))('pg') as {
  Client: new (options: { connectionString: string }) => PgClient;
};

async function psql(sql: string): Promise<string> {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const { rows } = await client.query(sql);
    const value = Object.values(rows[0] ?? {})[0];
    return value === true ? 't' : value === false ? 'f' : String(value);
  } finally {
    await client.end();
  }
}

function pnpm(...args: string[]) {
  return spawnSync('pnpm', args, { cwd: repoDir, encoding: 'utf8', timeout: 600_000, env: process.env });
}

function trackedFiles(): string[] {
  return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: repoDir, encoding: 'utf8' })
    .split('\n')
    .filter((path) => path && !path.includes('eval-hidden'));
}

describe('migrations owned by @job-market/database (issue #20)', () => {
  test('packages/db is removed and nothing imports @job-market/db', () => {
    assert.equal(existsSync(join(repoDir, 'packages/db')), false);
    const offenders = trackedFiles()
      .filter((path) => /\.(ts|tsx|json|mjs|js)$/.test(path) && !path.endsWith('pnpm-lock.yaml'))
      .filter((path) => /@job-market\/db(?![a-z])/.test(readFileSync(join(repoDir, path), 'utf8')));
    assert.deepEqual(offenders, []);
  });

  test('packages/database/migrations holds only the new history', () => {
    const folders = readdirSync(migrationsDir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    assert.ok(folders.length >= 2 && folders.length <= 5, `new history is a few migrations: ${folders.join(', ')}`);
    const old = folders.filter((name) => /^202611/.test(name));
    assert.deepEqual(old, [], 'no migrations from the old history');
  });

  test('an empty database is migrated to geo_* with data and vacancies, journal is drizzle.__drizzle_migrations', async () => {
    assert.equal(await psql(`SELECT to_regclass('drizzle.__drizzle_migrations') IS NOT NULL`), 't');
    const journal = Number(await psql('SELECT count(*) FROM drizzle.__drizzle_migrations'));
    const folders = readdirSync(migrationsDir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).length;
    assert.equal(journal, folders);
    assert.equal(await psql(`SELECT count(*) FROM pg_tables WHERE tablename LIKE '%drizzle_migrations%' AND schemaname <> 'drizzle'`), '0');
    assert.ok(Number(await psql('SELECT count(*) FROM geo_countries')) > 200);
    assert.ok(Number(await psql('SELECT count(*) FROM geo_cities')) > 1000);
    assert.ok(Number(await psql('SELECT count(*) FROM geo_aliases')) > 0);
    assert.equal(await psql(`SELECT to_regclass('public.vacancies') IS NOT NULL`), 't');
  });

  test('a second db:migrate:test does nothing', async () => {
    const before = await psql('SELECT count(*) FROM drizzle.__drizzle_migrations');
    const run = pnpm('db:migrate:test');
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.equal(await psql('SELECT count(*) FROM drizzle.__drizzle_migrations'), before);
  });

  test('db:generate without schema changes creates no files', () => {
    const before = readdirSync(migrationsDir, { recursive: true }).length;
    const run = pnpm('db:generate');
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.equal(readdirSync(migrationsDir, { recursive: true }).length, before, run.stdout);
  });

  test('CI and the Vercel build point at the new package', () => {
    const ci = readFileSync(join(repoDir, '.github/workflows/ci.yml'), 'utf8');
    assert.ok(ci.includes('packages/database/migrations'), 'CI checks packages/database/migrations');
    assert.ok(!/packages\/db\//.test(ci), 'CI has no packages/db/');
    const vercel = JSON.parse(readFileSync(join(repoDir, 'apps/web/vercel.json'), 'utf8')) as { buildCommand?: string };
    assert.ok(vercel.buildCommand?.includes('migrate'), 'buildCommand applies migrations');
    const scripts = JSON.parse(readFileSync(join(repoDir, 'package.json'), 'utf8')).scripts as Record<string, string>;
    assert.ok(!/@job-market\/db(?![a-z])/.test(JSON.stringify(scripts)), 'root scripts do not use @job-market/db');
  });
});
