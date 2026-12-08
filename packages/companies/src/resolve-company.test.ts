import assert from 'node:assert/strict';
import { after, beforeEach, describe, test } from 'node:test';

import { companies, companyKeys, Db } from '@job-market/db';
import { eq, like, sql } from 'drizzle-orm';
import { Effect, Logger, References } from 'effect';

import { lockKeys, resolveCompany } from './resolve-company.ts';
import type { CompanyInput } from './resolve-company.ts';

const KEY = 'cmp-resolve-tst';

type Warning = {
  readonly message: unknown;
  readonly annotations: Readonly<Record<string, unknown>>;
};

const warnings: Warning[] = [];

const CapturedWarnings = Logger.layer([
  Logger.make(({ message, logLevel, fiber }) => {
    if (logLevel !== 'Warn') return;
    warnings.push({
      message,
      annotations: fiber.getRef(References.CurrentLogAnnotations),
    });
  }),
]);

function run<A, E>(effect: Effect.Effect<A, E, Db>): Promise<A> {
  return Effect.runPromise(
    effect.pipe(Effect.provide(Db.layer), Effect.provide(CapturedWarnings)),
  );
}

async function match(input: Partial<CompanyInput>): Promise<string | null> {
  return run(
    Effect.gen(function* () {
      const db = yield* Db;
      const found = yield* db.transaction(() =>
        resolveCompany({ company: null, companyUrl: null, ...input }),
      );
      return found?.companyId ?? null;
    }),
  );
}

const keysOfCompany = Effect.fn('keysOfCompany')(function* (companyId: string) {
  const db = yield* Db;
  const rows = yield* db
    .select({ kind: companyKeys.kind, value: companyKeys.value })
    .from(companyKeys)
    .where(eq(companyKeys.companyId, companyId));
  return rows.map((row) => `${row.kind} ${row.value}`).toSorted();
});

const namesLike = Effect.fn('namesLike')(function* (pattern: string) {
  const db = yield* Db;
  const rows = yield* db
    .select({ name: companies.name })
    .from(companies)
    .where(like(companies.name, pattern));
  return rows.map((row) => row.name);
});

const heldAdvisoryLocks = Effect.gen(function* () {
  const db = yield* Db;
  const result = yield* db.execute<{ count: number }>(
    sql`SELECT count(*)::int AS count FROM pg_locks WHERE locktype = 'advisory' AND granted AND pid = pg_backend_pid()`,
  );
  return result.rows[0]?.count;
});

async function nameOf(companyId: string): Promise<string | undefined> {
  const rows = await run(
    Effect.gen(function* () {
      const db = yield* Db;
      return yield* db
        .select({ name: companies.name })
        .from(companies)
        .where(eq(companies.id, companyId));
    }),
  );
  return rows[0]?.name;
}

async function removeTestRows(): Promise<void> {
  await run(
    Effect.gen(function* () {
      const db = yield* Db;
      yield* db.delete(companyKeys).where(like(companyKeys.value, `%${KEY}%`));
      yield* db.delete(companies).where(like(companies.name, `%${KEY}%`));
    }),
  );
}

describe('resolveCompany', () => {
  beforeEach(async () => {
    await removeTestRows();
    warnings.length = 0;
  });

  after(async () => {
    await removeTestRows();
  });

  test('no company and no link give no company', async () => {
    assert.equal(
      await match({ company: '  ', companyUrl: 'https://t.me/forhr' }),
      null,
    );
  });

  test('a new name creates a company with the name key', async () => {
    const id = await match({ company: ` Acme ${KEY} ` });

    assert.ok(id !== null);
    assert.equal(await nameOf(id), `Acme ${KEY}`);
    assert.deepEqual(await run(keysOfCompany(id)), [`name acme ${KEY}`]);
  });

  test('a link of a known company adds its domain key', async () => {
    const id = await match({ company: `Acme ${KEY}` });

    const again = await match({
      company: `Acme ${KEY}`,
      companyUrl: `https://acme-${KEY}.io`,
    });

    assert.equal(again, id);
    assert.ok(id !== null);
    assert.deepEqual(await run(keysOfCompany(id)), [
      `domain acme-${KEY}.io`,
      `name acme ${KEY}`,
    ]);
  });

  test('another spelling of the name finds the same company', async () => {
    const id = await match({ company: `Acme ${KEY}` });

    assert.equal(await match({ company: `ACME ${KEY} Inc` }), id);
  });

  test('a link without a name names the company by its domain', async () => {
    const id = await match({
      companyUrl: `https://careers.acme-${KEY}.io/jobs/1`,
    });

    assert.ok(id !== null);
    assert.equal(await nameOf(id), `acme-${KEY}.io`);
  });

  test('a LinkedIn page without a name names the company by its slug', async () => {
    const id = await match({
      companyUrl: `https://www.linkedin.com/company/acme-${KEY}`,
    });

    assert.ok(id !== null);
    assert.equal(await nameOf(id), `acme-${KEY}`);
  });

  test('the domain wins over the name, and a taken key stays with its company', async () => {
    const byName = await match({ company: `Initech ${KEY}` });
    const byDomain = await match({ companyUrl: `https://initech-${KEY}.io` });
    assert.ok(byName !== null && byDomain !== null);

    const id = await match({
      company: `Initech ${KEY}`,
      companyUrl: `https://initech-${KEY}.io`,
    });

    assert.equal(id, byDomain);
    assert.deepEqual(await run(keysOfCompany(byName)), [`name initech ${KEY}`]);
    assert.deepEqual(await run(keysOfCompany(byDomain)), [
      `domain initech-${KEY}.io`,
    ]);
    assert.deepEqual(warnings, [
      {
        message: [
          'company key conflict',
          {
            kind: 'name',
            value: `initech ${KEY}`,
            companyId: byDomain,
            keyCompanyId: byName,
          },
        ],
        annotations: { module: 'companies' },
      },
    ]);
  });

  test('two transactions with one new company create it once', async () => {
    const [first, second] = await run(
      Effect.gen(function* () {
        const db = yield* Db;
        const resolveAndHold = db.transaction(() =>
          resolveCompany({ company: `Globex ${KEY}`, companyUrl: null }).pipe(
            Effect.tap(Effect.sleep('100 millis')),
          ),
        );
        return yield* Effect.all([resolveAndHold, resolveAndHold], {
          concurrency: 2,
        });
      }),
    );

    assert.ok(first !== null && second !== null);
    assert.equal(second.companyId, first.companyId);
    assert.deepEqual(await run(namesLike(`Globex ${KEY}`)), [`Globex ${KEY}`]);
  });

  test('two roles in one transaction get one company', async () => {
    const [first, second] = await run(
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db.transaction(() =>
          Effect.all([
            resolveCompany({ company: `Globex ${KEY}`, companyUrl: null }),
            resolveCompany({ company: `Globex ${KEY}`, companyUrl: null }),
          ]),
        );
      }),
    );

    assert.ok(first !== null);
    assert.equal(second?.companyId, first.companyId);
  });

  test('a rollback of the caller transaction undoes the company and its keys', async () => {
    const seenInside = await run(
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* Effect.flip(
          db.transaction(() =>
            Effect.gen(function* () {
              const found = yield* resolveCompany({
                company: `Rollback ${KEY}`,
                companyUrl: `https://rollback-${KEY}.io`,
              });
              return yield* Effect.fail({
                resolved: found !== null,
                names: yield* namesLike(`Rollback ${KEY}`),
                locks: yield* heldAdvisoryLocks,
              });
            }),
          ),
        );
      }),
    );

    assert.deepEqual(seenInside, {
      resolved: true,
      names: [`Rollback ${KEY}`],
      locks: 2,
    });
    assert.deepEqual(await run(namesLike(`Rollback ${KEY}`)), []);
    assert.deepEqual(
      await run(
        Effect.gen(function* () {
          const db = yield* Db;
          return yield* db
            .select({ value: companyKeys.value })
            .from(companyKeys)
            .where(like(companyKeys.value, `%rollback%${KEY}%`));
        }),
      ),
      [],
    );
  });
});

describe('lockKeys', () => {
  test('holds one lock per distinct key in the caller transaction', async () => {
    const held = await run(
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db.transaction(() =>
          Effect.gen(function* () {
            yield* lockKeys([
              { kind: 'name', value: `b ${KEY}` },
              { kind: 'domain', value: `a-${KEY}.io` },
              { kind: 'name', value: `b ${KEY}` },
            ]);
            return yield* heldAdvisoryLocks;
          }),
        );
      }),
    );

    assert.equal(held, 2);
  });
});
