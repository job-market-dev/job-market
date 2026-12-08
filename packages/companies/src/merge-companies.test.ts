import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import {
  companies,
  companyKeys,
  Db,
  publications,
  sources,
  vacancies,
} from '@job-market/db';
import { and, eq, inArray, like, sql } from 'drizzle-orm';
import { Effect, Latch, Schedule } from 'effect';

import { CompanyNotFoundError } from './company-not-found-error.ts';
import { mergeCompanies } from './merge-companies.ts';
import { lockKeys, resolveCompany } from './resolve-company.ts';
import { SameCompanyError } from './same-company-error.ts';

const KEY = 'cmp-merge-tst';
const MISSING = '00000000-0000-4000-8000-000000000000';
let publicationId = '';
let fromId = '';
let intoId = '';

function run<A, E>(effect: Effect.Effect<A, E, Db>): Promise<A> {
  return Effect.runPromise(effect.pipe(Effect.provide(Db.layer)));
}

const company = Effect.fn('company')(function* (
  name: string,
  keys: readonly string[],
) {
  const db = yield* Db;
  const [row] = yield* db
    .insert(companies)
    .values({ name })
    .returning({ id: companies.id });
  assert.ok(row !== undefined);
  yield* db.insert(companyKeys).values(
    keys.map((value) => ({
      kind: 'name' as const,
      value,
      companyId: row.id,
    })),
  );
  return row.id;
});

const vacancyCompanies = Effect.gen(function* () {
  const db = yield* Db;
  const rows = yield* db
    .select({ companyId: vacancies.companyId })
    .from(vacancies)
    .where(eq(vacancies.publicationId, publicationId))
    .orderBy(vacancies.position);
  return rows.map((row) => row.companyId);
});

const blocksAnotherSession = Effect.gen(function* () {
  const db = yield* Db;
  const result = yield* db.execute<{ blocks: boolean }>(
    sql`SELECT EXISTS (SELECT 1 FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY (pg_blocking_pids(pid))) AS blocks`,
  );
  return result.rows[0]?.blocks === true;
});

const untilAnotherSessionWaits = blocksAnotherSession.pipe(
  Effect.repeat({
    until: (blocks) => blocks,
    schedule: Schedule.spaced('10 millis'),
  }),
  Effect.timeout('5 seconds'),
);

const removeCompanies = Effect.gen(function* () {
  const db = yield* Db;
  yield* db.delete(vacancies).where(eq(vacancies.publicationId, publicationId));
  yield* db.delete(companyKeys).where(like(companyKeys.value, `%${KEY}%`));
  yield* db.delete(companies).where(like(companies.name, `%${KEY}%`));
});

const removeTestRows = Effect.gen(function* () {
  const db = yield* Db;
  yield* db.delete(publications).where(eq(publications.externalId, `${KEY}/1`));
  yield* db.delete(sources).where(eq(sources.key, KEY));
  yield* db.delete(companyKeys).where(like(companyKeys.value, `%${KEY}%`));
  yield* db.delete(companies).where(like(companies.name, `%${KEY}%`));
});

describe('mergeCompanies', () => {
  before(async () => {
    publicationId = await run(
      Effect.gen(function* () {
        yield* removeTestRows;
        const db = yield* Db;
        const [source] = yield* db
          .insert(sources)
          .values({
            connector: 'open-telegram',
            key: KEY,
            platform: 'geekjobs',
            name: KEY,
          })
          .returning({ id: sources.id });
        assert.ok(source !== undefined);
        const [publication] = yield* db
          .insert(publications)
          .values({
            sourceId: source.id,
            connector: 'open-telegram',
            externalId: `${KEY}/1`,
            url: `https://t.me/${KEY}/1`,
            content: 'Ищем',
            postedAt: new Date('2026-11-20T10:00:00.000Z'),
            contentHash: 'hash',
            status: 'vacancy',
          })
          .returning({ id: publications.id });
        assert.ok(publication !== undefined);
        return publication.id;
      }),
    );
  });

  beforeEach(async () => {
    [fromId, intoId] = await run(
      Effect.gen(function* () {
        yield* removeCompanies;
        const from = yield* company(`Yandex LLC ${KEY}`, [
          `yandex llc ${KEY}`,
          `yandex ${KEY}`,
        ]);
        const into = yield* company(`Яндекс ${KEY}`, [`яндекс ${KEY}`]);
        const db = yield* Db;
        yield* db.insert(vacancies).values(
          [from, from, from, into].map((companyId, position) => ({
            publicationId,
            position,
            schemaVersion: 1 as const,
            title: `Роль ${String(position)}`,
            hiringParty: 'employer' as const,
            companyId,
            isRemoteFromAnywhere: false,
            apply: { urls: [], emails: [], directMessage: true },
            summary: 'Делать продукт.',
          })),
        );
        return [from, into] as const;
      }),
    );
  });

  after(async () => {
    await run(removeTestRows);
  });

  test('keys and vacancies move to the kept company, the other one is removed', async () => {
    const summary = await run(mergeCompanies(fromId, intoId));

    assert.deepEqual(summary, {
      keys: 2,
      vacancies: 3,
      removed: `Yandex LLC ${KEY}`,
    });
    assert.deepEqual(await run(vacancyCompanies), [
      intoId,
      intoId,
      intoId,
      intoId,
    ]);
    const [keys, rows] = await run(
      Effect.gen(function* () {
        const db = yield* Db;
        return [
          yield* db
            .select({ value: companyKeys.value })
            .from(companyKeys)
            .where(eq(companyKeys.companyId, intoId)),
          yield* db
            .select({ id: companies.id, name: companies.name })
            .from(companies)
            .where(inArray(companies.id, [fromId, intoId])),
        ] as const;
      }),
    );
    assert.equal(keys.length, 3);
    assert.deepEqual(rows, [{ id: intoId, name: `Яндекс ${KEY}` }]);
  });

  test('after the merge a key of the removed company finds the kept one', async () => {
    await run(mergeCompanies(fromId, intoId));

    const found = await run(
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db.transaction(() =>
          resolveCompany({ company: `Yandex ${KEY}`, companyUrl: null }),
        );
      }),
    );

    assert.equal(found?.companyId, intoId);
  });

  test('a merge waits for a parse that holds a key of the removed company', async () => {
    const [, summary] = await run(
      Effect.gen(function* () {
        const keyLocked = yield* Latch.make();
        const parse = Effect.gen(function* () {
          const db = yield* Db;
          yield* db.transaction(
            Effect.fnUntraced(function* () {
              yield* lockKeys([{ kind: 'name', value: `yandex ${KEY}` }]);
              yield* keyLocked.open;
              yield* untilAnotherSessionWaits;
              yield* db.insert(vacancies).values({
                publicationId,
                position: 4,
                schemaVersion: 1,
                title: 'Роль 4',
                hiringParty: 'employer',
                companyId: fromId,
                isRemoteFromAnywhere: false,
                apply: { urls: [], emails: [], directMessage: true },
                summary: 'Делать продукт.',
              });
            }),
          );
        });
        const merge = keyLocked.await.pipe(
          Effect.andThen(mergeCompanies(fromId, intoId)),
        );
        return yield* Effect.all([parse, merge], {
          concurrency: 'unbounded',
        });
      }),
    );

    assert.equal(summary.vacancies, 4);
    assert.deepEqual(await run(vacancyCompanies), [
      intoId,
      intoId,
      intoId,
      intoId,
      intoId,
    ]);
  });

  test('a parse moving a vacancy to the kept company does not deadlock with a merge', async () => {
    const [, summary] = await run(
      Effect.gen(function* () {
        const fromKeysHeld = yield* Latch.make();
        const mergeWaits = yield* Latch.make();
        const parsed = yield* Latch.make();
        const holdFromKeys = Effect.gen(function* () {
          const db = yield* Db;
          yield* db.transaction(
            Effect.fnUntraced(function* () {
              yield* db
                .select({ id: companyKeys.companyId })
                .from(companyKeys)
                .where(eq(companyKeys.companyId, fromId))
                .for('update');
              yield* fromKeysHeld.open;
              yield* untilAnotherSessionWaits;
              yield* mergeWaits.open;
              yield* parsed.await.pipe(Effect.timeout('5 seconds'));
            }),
          );
        });
        const merge = fromKeysHeld.await.pipe(
          Effect.andThen(mergeCompanies(fromId, intoId)),
        );
        const parse = Effect.gen(function* () {
          yield* mergeWaits.await;
          const db = yield* Db;
          yield* db.transaction(
            Effect.fnUntraced(function* () {
              const match = yield* resolveCompany({
                company: `Яндекс ${KEY}`,
                companyUrl: null,
              });
              assert.equal(match?.companyId, intoId);
              yield* db
                .update(vacancies)
                .set({ companyId: intoId })
                .where(
                  and(
                    eq(vacancies.publicationId, publicationId),
                    eq(vacancies.position, 0),
                  ),
                );
            }),
          );
          yield* parsed.open;
        });
        return yield* Effect.all([holdFromKeys, merge, parse], {
          concurrency: 'unbounded',
        });
      }),
    );

    assert.equal(summary.vacancies, 2);
    assert.deepEqual(await run(vacancyCompanies), [
      intoId,
      intoId,
      intoId,
      intoId,
    ]);
  });

  test('a company is not merged into itself', async () => {
    const error = await run(Effect.flip(mergeCompanies(intoId, intoId)));

    assert.ok(error instanceof SameCompanyError);
    assert.equal(
      error.message,
      `Company ${intoId} cannot be merged into itself`,
    );
    assert.deepEqual(await run(vacancyCompanies), [
      fromId,
      fromId,
      fromId,
      intoId,
    ]);
  });

  test('a missing company is reported by its id and nothing changes', async () => {
    const error = await run(Effect.flip(mergeCompanies(MISSING, intoId)));

    assert.ok(error instanceof CompanyNotFoundError);
    assert.equal(error.id, MISSING);
    assert.deepEqual(await run(vacancyCompanies), [
      fromId,
      fromId,
      fromId,
      intoId,
    ]);
  });

  test('a missing kept company is reported by its id and nothing changes', async () => {
    const error = await run(Effect.flip(mergeCompanies(fromId, MISSING)));

    assert.ok(error instanceof CompanyNotFoundError);
    assert.equal(error.id, MISSING);
    assert.deepEqual(await run(vacancyCompanies), [
      fromId,
      fromId,
      fromId,
      intoId,
    ]);
  });
});
