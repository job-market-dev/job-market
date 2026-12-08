import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { asc, eq, inArray, like } from 'drizzle-orm';
import { Effect, ManagedRuntime } from 'effect';

import { Db } from '../../client.ts';
import {
  monitoringEvents,
  monitoringSources,
  platforms,
  publicationLinks,
  publications,
  sourceRuns,
  sources,
  vacancies,
  vacancyDuplicates,
} from '../index.ts';
import type { NewPublicationRow, NewVacancyRow } from '../index.ts';

const runtime = ManagedRuntime.make(Db.layer);

function onDb<A, E>(effect: Effect.Effect<A, E, Db>): Promise<A> {
  return runtime.runPromise(effect);
}

const PREFIX = 'test_db_monitoring_';
const PLATFORM = 'test-monitoring';

const BASE = new Date('2026-11-20T00:00:00.000Z').getTime();
const at = (minutes: number): Date => new Date(BASE + minutes * 60 * 1000);

let ids: { a: string; b: string } = { a: '', b: '' };

const addSource = Effect.fn('addSource')(function* (
  suffix: string,
  platform: string,
) {
  const db = yield* Db;
  const [row] = yield* db
    .insert(sources)
    .values({
      connector: 'open-telegram',
      key: `${PREFIX}${suffix}`,
      platform,
      name: `Источник ${suffix}`,
    })
    .returning({ id: sources.id });
  assert.ok(row !== undefined);
  return row.id;
});

const addPublication = Effect.fn('addPublication')(function* (
  sourceId: string,
  number: number,
  fields: Partial<NewPublicationRow>,
) {
  const db = yield* Db;
  const [row] = yield* db
    .insert(publications)
    .values({
      sourceId,
      connector: 'open-telegram',
      externalId: `${PREFIX}${String(number)}`,
      url: `https://t.me/${PREFIX}/${String(number)}`,
      content: 'Ищем фронтендера',
      postedAt: at(0),
      contentHash: `${PREFIX}${String(number)}`,
      ...fields,
    })
    .returning({ id: publications.id });
  assert.ok(row !== undefined);
  return row.id;
});

function vacancy(
  publicationId: string,
  position: number,
  minutes: number,
): NewVacancyRow {
  return {
    publicationId,
    position,
    schemaVersion: 2,
    title: `Роль ${String(position)}`,
    hiringParty: 'employer',
    occupationId: 'root',
    isRemoteFromAnywhere: false,
    apply: { urls: [], emails: [], directMessage: true },
    summary: 'Делать продукт.',
    createdAt: at(minutes),
  };
}

const removeRows = Effect.gen(function* () {
  const db = yield* Db;
  const ours = yield* db
    .select({ id: sources.id })
    .from(sources)
    .where(like(sources.key, `${PREFIX}%`));
  yield* db.delete(publications).where(
    inArray(
      publications.sourceId,
      ours.map(({ id }) => id),
    ),
  );
  yield* db.delete(sources).where(like(sources.key, `${PREFIX}%`));
  yield* db.delete(platforms).where(eq(platforms.id, PLATFORM));
});

const addEvents = Effect.gen(function* () {
  const db = yield* Db;
  yield* db.insert(platforms).values({ id: PLATFORM, name: 'Test monitoring' });
  ids = {
    a: yield* addSource('a', PLATFORM),
    b: yield* addSource('b', 'geekjobs'),
  };
  const { a, b } = ids;

  const original = yield* addPublication(b, 1, {
    status: 'vacancy',
    createdAt: at(1),
  });
  const found = yield* addPublication(a, 2, {
    status: 'vacancy',
    createdAt: at(2),
  });
  yield* addPublication(a, 3, {
    status: 'not_vacancy',
    notVacancyReason: 'trash',
    note: 'реклама курса',
    createdAt: at(3),
    processedAt: at(30),
  });
  yield* addPublication(a, 4, {
    status: 'duplicate',
    duplicateOfId: original,
    createdAt: at(4),
    processedAt: at(40),
  });
  yield* addPublication(a, 5, {
    status: 'failed',
    attempts: 3,
    lastError: 'Model timed out',
    createdAt: at(5),
    processedAt: at(50),
  });
  yield* addPublication(a, 6, {
    status: 'pending',
    attempts: 1,
    createdAt: at(6),
  });
  yield* addPublication(a, 7, {
    status: 'processing',
    attempts: 2,
    lastError: 'Model timed out',
    createdAt: at(7),
  });

  yield* db
    .insert(vacancies)
    .values([vacancy(found, 0, 20), vacancy(found, 1, 21)]);
  yield* db.insert(vacancyDuplicates).values({
    publicationId: found,
    originalId: original,
    title: 'Frontend-разработчик',
    createdAt: at(22),
  });
  yield* db.insert(publicationLinks).values([
    {
      publicationId: found,
      position: 0,
      url: 'https://www.linkedin.com/jobs/view/1',
      host: 'linkedin.com',
      status: 'failed',
      error: 'HTTP 999',
    },
    {
      publicationId: found,
      position: 1,
      url: 'https://example.com/job',
      host: 'example.com',
      status: 'read',
      reader: 'html',
    },
  ]);
  yield* db.insert(sourceRuns).values([
    {
      sourceId: a,
      status: 'done',
      inserted: 6,
      startedAt: at(60),
      finishedAt: at(61),
    },
    {
      sourceId: a,
      status: 'more',
      inserted: 0,
      startedAt: at(62),
      finishedAt: at(63),
    },
    {
      sourceId: a,
      status: 'failed',
      inserted: 3,
      error: 'HTTP 503',
      startedAt: at(64),
      finishedAt: at(65),
    },
  ]);
});

before(async () => {
  await onDb(removeRows);
  await onDb(addEvents);
});

after(async () => {
  await onDb(removeRows);
  await runtime.dispose();
});

describe('monitoring.events', () => {
  test('counts each kind of event by its own time, source and detail', async () => {
    const rows = await onDb(
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db
          .select({
            at: monitoringEvents.at,
            kind: monitoringEvents.kind,
            sourceId: monitoringEvents.sourceId,
            source: monitoringEvents.source,
            platform: monitoringEvents.platform,
            detail: monitoringEvents.detail,
          })
          .from(monitoringEvents)
          .where(inArray(monitoringEvents.sourceId, [ids.a, ids.b]))
          .orderBy(asc(monitoringEvents.at), asc(monitoringEvents.kind));
      }),
    );

    const fromA = { sourceId: ids.a, source: 'Источник a', platform: PLATFORM };
    const fromB = {
      sourceId: ids.b,
      source: 'Источник b',
      platform: 'geekjobs',
    };
    const publication = (minutes: number) => ({
      at: at(minutes),
      kind: 'publication',
      detail: null,
      ...fromA,
    });
    assert.deepEqual(rows, [
      { at: at(1), kind: 'publication', detail: null, ...fromB },
      { at: at(2), kind: 'link_error', detail: 'linkedin.com', ...fromA },
      publication(2),
      publication(3),
      publication(4),
      publication(5),
      publication(6),
      publication(7),
      { at: at(20), kind: 'vacancy', detail: null, ...fromA },
      { at: at(21), kind: 'vacancy', detail: null, ...fromA },
      {
        at: at(22),
        kind: 'vacancy_duplicate',
        detail: 'Frontend-разработчик',
        ...fromA,
      },
      { at: at(30), kind: 'not_vacancy', detail: 'trash', ...fromA },
      { at: at(40), kind: 'duplicate', detail: null, ...fromA },
      {
        at: at(50),
        kind: 'extraction_error',
        detail: 'Model timed out',
        ...fromA,
      },
      { at: at(65), kind: 'parse_error', detail: 'HTTP 503', ...fromA },
    ]);
  });
});

describe('monitoring.sources', () => {
  test('lists sources with their platforms', async () => {
    const rows = await onDb(
      Effect.gen(function* () {
        const db = yield* Db;
        return yield* db
          .select()
          .from(monitoringSources)
          .where(inArray(monitoringSources.id, [ids.a, ids.b]))
          .orderBy(asc(monitoringSources.name));
      }),
    );

    assert.deepEqual(rows, [
      {
        id: ids.a,
        name: 'Источник a',
        platform: PLATFORM,
        connector: 'open-telegram',
        enabled: true,
      },
      {
        id: ids.b,
        name: 'Источник b',
        platform: 'geekjobs',
        connector: 'open-telegram',
        enabled: true,
      },
    ]);
  });
});
