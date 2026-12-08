import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { and, desc, eq, sql } from 'drizzle-orm';
import { Effect, ManagedRuntime } from 'effect';

import { Db } from '../../client.ts';
import { publications } from '../publication/publication.ts';
import { sources } from '../publication/source.ts';
import { vacancies } from './vacancy.ts';
import type { NewVacancyRow } from './vacancy.ts';

const runtime = ManagedRuntime.make(Db.layer);

function onDb<A, E>(effect: Effect.Effect<A, E, Db>): Promise<A> {
  return runtime.runPromise(effect);
}

const KEY = 'db-vacancy-search-test';

let publicationId = '';

function vacancy(
  position: number,
  fields: Partial<NewVacancyRow> = {},
): NewVacancyRow {
  return {
    publicationId,
    position,
    schemaVersion: 2,
    title: `Engineer ${String(position)}`,
    hiringParty: 'employer',
    occupationId: 'root',
    isRemoteFromAnywhere: false,
    apply: { urls: [], emails: [], directMessage: true },
    summary: 'Делать продукт.',
    ...fields,
  };
}

const removeTestRows = Effect.gen(function* () {
  const db = yield* Db;
  yield* db.delete(publications).where(eq(publications.externalId, KEY));
  yield* db.delete(sources).where(eq(sources.key, KEY));
});

const searchTitles = Effect.fn('searchTitles')(function* (query: string) {
  const db = yield* Db;
  const tsQuery = sql`websearch_to_tsquery('russian', ${query})`;
  const rows = yield* db
    .select({ title: vacancies.title })
    .from(vacancies)
    .where(
      and(
        eq(vacancies.publicationId, publicationId),
        sql`${vacancies.searchVector} @@ ${tsQuery}`,
      ),
    )
    .orderBy(
      desc(sql`ts_rank(${vacancies.searchVector}, ${tsQuery})`),
      vacancies.position,
    );
  return rows.map(({ title }) => title);
});

describe('vacancies.search_vector', () => {
  before(async () => {
    await onDb(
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
            externalId: KEY,
            url: `https://t.me/${KEY}/1`,
            content: 'Ищем инженеров',
            postedAt: new Date('2026-11-20T10:00:00.000Z'),
            contentHash: KEY,
          })
          .returning({ id: publications.id });
        assert.ok(publication !== undefined);
        publicationId = publication.id;
        yield* db.insert(vacancies).values([
          vacancy(0, {
            title: 'Backend Engineer',
            requirements: ['Опыт с Kafka от двух лет'],
          }),
          vacancy(1, { title: 'Kafka Engineer' }),
          vacancy(2, { title: 'Data Engineer', niceSkills: ['Flink'] }),
          vacancy(3, {
            title: 'Platform Engineer',
            benefits: ['Абонемент в спортзал'],
          }),
        ]);
      }),
    );
  });

  after(async () => {
    await onDb(removeTestRows);
    await runtime.dispose();
  });

  test('a word in the title ranks above the same word in requirements', async () => {
    assert.deepEqual(await onDb(searchTitles('kafka')), [
      'Kafka Engineer',
      'Backend Engineer',
    ]);
  });

  test('nice-to-have skills are searchable', async () => {
    assert.deepEqual(await onDb(searchTitles('flink')), ['Data Engineer']);
  });

  test('benefits are not searchable', async () => {
    assert.deepEqual(await onDb(searchTitles('спортзал')), []);
  });
});
