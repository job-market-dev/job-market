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
import { eq, like } from 'drizzle-orm';
import { Effect } from 'effect';

import { rematchCompanies } from './rematch-companies.ts';

const KEY = 'cmp-rematch-tst';
let publicationId = '';

function run<A, E>(effect: Effect.Effect<A, E, Db>): Promise<A> {
  return Effect.runPromise(effect.pipe(Effect.provide(Db.layer)));
}

function vacancy(
  position: number,
  company: string | null,
  companyUrl: string | null,
) {
  return {
    publicationId,
    position,
    schemaVersion: 1 as const,
    title: `Роль ${String(position)}`,
    company,
    companyUrl,
    hiringParty: 'employer' as const,
    isRemoteFromAnywhere: false,
    apply: { urls: [], emails: [], directMessage: true },
    summary: 'Делать продукт.',
  };
}

const removeCompanies = Effect.gen(function* () {
  const db = yield* Db;
  yield* db.delete(companyKeys).where(like(companyKeys.value, `%${KEY}%`));
  yield* db.delete(companies).where(like(companies.name, `%${KEY}%`));
});

const removeTestRows = Effect.gen(function* () {
  const db = yield* Db;
  yield* db.delete(publications).where(eq(publications.externalId, `${KEY}/1`));
  yield* db.delete(sources).where(eq(sources.key, KEY));
  yield* removeCompanies;
});

const rematch = (batchSize = 500) =>
  run(rematchCompanies({ publicationIds: [publicationId], batchSize }));

describe('rematchCompanies', () => {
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
            content: 'Ищем троих',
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
    await run(
      Effect.gen(function* () {
        const db = yield* Db;
        yield* db
          .delete(vacancies)
          .where(eq(vacancies.publicationId, publicationId));
        yield* removeCompanies;
        yield* db
          .insert(vacancies)
          .values([
            vacancy(0, `Yandex ${KEY}`, `https://${KEY}.ru`),
            vacancy(1, `Яндекс ${KEY}`, `https://careers.${KEY}.ru/jobs`),
            vacancy(2, null, null),
          ]);
      }),
    );
  });

  after(async () => {
    await run(removeTestRows);
  });

  test('two spellings with one site get one company', async () => {
    const summary = await rematch();

    assert.deepEqual(summary, {
      processed: 3,
      changed: 2,
      created: 1,
      withoutCompany: 1,
    });
    const rows = await run(
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db
          .select({ companyId: vacancies.companyId })
          .from(vacancies)
          .where(eq(vacancies.publicationId, publicationId))
          .orderBy(vacancies.position);
      }),
    );
    const [first] = rows;
    assert.ok(typeof first?.companyId === 'string');
    assert.deepEqual(
      rows.map((row) => row.companyId),
      [first.companyId, first.companyId, null],
    );
  });

  test('a second run changes nothing', async () => {
    await rematch();

    assert.deepEqual(await rematch(), {
      processed: 3,
      changed: 0,
      created: 0,
      withoutCompany: 1,
    });
  });

  test('small batches still process every vacancy', async () => {
    const summary = await rematch(2);

    assert.equal(summary.processed, 3);
    assert.equal(summary.changed, 2);
  });
});
